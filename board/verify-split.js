'use strict';
const fs = require('fs');
const path = require('path');

const MAX_ITEMS = 8, MANY = 5, QUIET_MS = 15 * 60e3, STALL_MS = 60 * 60e3, DAY_MAX = 4;
const WAKE_AFTER_MS = 5 * 60e3, WAKE_AGAIN_MS = 30 * 60e3, WAKE_MAX = 2;   // 🕓 로 꺼진 묶음 방 — 5분 조용하면 깨움 · 두 번까지 · 그래도면 새 검증
const IDLE_MS = 2 * 60e3;   // 보고 없이 쉬는 방을 «일하는 중» 에서 빼기까지
const DEF_FILE = 'scripts/verify-split.json';
const HASH = /^[0-9a-f]{7,40}$/;

/** 설정 파일 읽기 → { ok, paths, ignore, now:[RegExp], fastNote, batch } | { ok:false, err } | null(등록 안 함) */
function conf(proj) {
  if (!proj || !proj.dir) return null;
  if (!proj.verifySplit && !fs.existsSync(path.join(proj.dir, DEF_FILE))) return null;
  const rel = String(proj.verifySplit || DEF_FILE), f = path.resolve(proj.dir, rel);
  if (!f.startsWith(path.resolve(proj.dir) + path.sep)) return { ok: false, err: 'path' };
  let j; try { j = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return { ok: false, err: e.code === 'ENOENT' ? 'nofile' : 'json', file: rel }; }
  const strs = (a) => (Array.isArray(a) ? a.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim()) : []);
  const paths = strs(j.paths), ignore = strs(j.ignore), fastNote = String(j.fastNote || '').trim(), batch = String(j.batch || '').trim();
  const now = []; for (const s of strs(j.nowPaths)) { try { now.push(new RegExp(s)); } catch (_) { return { ok: false, err: 'nowPaths', file: rel }; } }
  if (!paths.length || paths.concat(ignore).some((p) => /^[-:/]/.test(p) || p.includes('..')) || !now.length || !fastNote || !batch) return { ok: false, err: 'fields', file: rel };
  return { ok: true, file: rel, paths, ignore, now, fastNote: fastNote.slice(0, 2000), batch: batch.slice(0, 3000) };
}

/** 보고 줄 읽기 — 줄 머리에 있을 때만 · 코드 묶음 안은 안 셈(finish-marks 와 같은 규칙) */
function parse(report) {
  const o = { rows: [], mid: [] }; let code = false;
  for (const raw of String(report || '').split('\n')) {
    if (/^\s*```/.test(raw)) { code = !code; continue; }
    if (code) continue;
    const l = raw.replace(/[*`]/g, '').replace(/^[\s>_-]+/, '');
    let m;
    if ((m = l.match(/^\[(검증함|Verified)\]\s*[:：—-]?\s*(.*)$/i))) o.verified = m[2].trim().slice(0, 300) || '-';
    else if ((m = l.match(/^\[(검증 전|Not verified yet)\]\s*[:：—-]?\s*(.*)$/i))) o.pending = m[2].trim().slice(0, 300) || '-';
    else if ((m = l.match(/^(?:검증 기준 커밋|Verified up to commit)\s*[:：]\s*([0-9a-f]{7,40})\b/i))) o.commit = m[1].toLowerCase();
    else if ((m = l.match(/^(?:도중 커밋 확인|Commits during verification)\s*[:：]\s*(.*)$/i))) { const w = m[1].toLowerCase().split(/[\s,]+/).filter(Boolean); o.mid = w.every((x) => HASH.test(x)) ? w : []; }   // 해시만 있을 때만 — «abc1234 는 확인 못 함» 같은 글을 확인함으로 읽지 않게
    else if ((m = l.match(/^(?:고친 커밋|Commits fixed here)\s*[:：]\s*(.*)$/i))) { const w = m[1].toLowerCase().split(/[\s,]+/).filter(Boolean); if (/^(없음|none)$/.test(w.join(' '))) o.fixed = []; else if (w.length && w.every((x) => HASH.test(x))) o.fixed = w; }   // 못 읽으면 undefined — 고침이 있는지 모르니 범위를 넓히는 쪽
    else if ((m = l.match(/^(\d{1,2})\s*\|\s*(통과|문제|pass|problem)\s*\|\s*(.*)$/i))) o.rows.push({ n: +m[1], ok: /통과|pass/i.test(m[2]), text: m[3].trim().slice(0, 300) });
  }
  return o;
}
const isFinal = (rep) => /^\s*[*#\s]*[✅❌]/u.test(String(rep || ''));
const isDone = (rep) => /^\s*[*#\s]*✅/.test(String(rep || ''));

function spec(c) { return ['--'].concat(c.paths, c.ignore.map((x) => ':(exclude)' + x)); }
const lines = (o) => String(o || '').split('\n').filter(Boolean);
const memo = new Map();
/** from..to 의 소스 커밋 — git 이 실패하면 null */
async function commits(git, dir, c, from, to) {
  if (!HASH.test(from || '') || !HASH.test(to || '')) return null;
  const key = from.length === 40 && to.length === 40 ? [dir, from, to, spec(c).join(' ')].join('|') : null;   // 두 해시 사이는 늘 같음 — 10초마다 git 을 다시 부르지 않게
  if (key && memo.has(key)) return memo.get(key).slice();
  const o = await git(dir, ['log', '--format=%H', from + '..' + to].concat(spec(c)));
  if (o === null) return null;
  if (key) { if (memo.size > 500) memo.clear(); memo.set(key, lines(o)); }
  return lines(o);
}
async function isAnc(git, dir, a, b) { return (await git(dir, ['merge-base', '--is-ancestor', a, b])) !== null; }

/**
 * 검증 전 커밋 — { ok, n, outside, list, head } · git 실패는 { ok:false } (부르는 쪽이 막음).
 * wait(묶음이 아직 안 본 일)가 있어도 막는다 — 8개 넘게 밀려 기준만 앞서 가는 경우.
 * 빼는 것: 스스로 검증한 방([검증함])의 범위. 단 검증 안 된 다른 방의 범위와 겹치는 커밋은 빼지 않는다(남의 커밋을 검증됨으로 세지 않게).
 * pin = 배포를 누를 때 고정한 커밋 — 그 뒤 커밋은 안 셈(이번 배포에 안 나감) · 그 뒤 커밋만 가진 끝난 일도 안 막음.
 */
async function pending(git, dir, c, v, pin) {
  if (!v || !v.mark) return { ok: true, n: 0, outside: 0, wait: 0, list: [] };
  const head = await git(dir, ['rev-parse', 'HEAD']); if (!head) return { ok: false };
  const wl = await waitsTo(git, dir, c, v, pin); if (!wl) return { ok: false };
  const wait = wl.length;
  const upto = pin || (v.on ? head : (v.until || head));
  const all = await commits(git, dir, c, v.mark.commit, upto); if (!all) return { ok: false };
  if (!v.on && !pin) {
    const after = await commits(git, dir, c, v.mark.commit, head); if (!after) return { ok: false };
    for (const r of Object.values(v.rooms || {})) if (r.state === 'work') {
      const x = await commits(git, dir, c, r.from, head); if (!x) return { ok: false };
      for (const h of x) if (after.includes(h) && !all.includes(h)) all.push(h);
    }
  }
  if (!all.length) return { ok: true, n: 0, outside: 0, wait, list: [], head, upto };
  const good = new Set(), bad = new Set(), known = new Set();
  for (const r of Object.values(v.rooms || {})) {
    for (const [a, b] of (r.segs || []).concat(r.state === 'work' ? [[r.from, head]] : [])) {
      const x = await commits(git, dir, c, a, b); if (!x) return { ok: false };
      for (const h of x) { bad.add(h); if (r.state === 'wait' || r.state === 'passed') known.add(h); }
    }
    for (const [a, b] of r.ok || []) { const x = await commits(git, dir, c, a, b); if (x) x.forEach((h) => good.add(h)); }
  }
  const list = all.filter((h) => !good.has(h) || bad.has(h));
  return { ok: true, n: list.length, outside: list.filter((h) => !known.has(h)).length, wait, list, head, upto };
}

/** 방이 시작함 */
function started(v, id, name, head, now) {
  v.rooms = v.rooms || {};
  v.rooms[id] = { name: String(name || '').slice(0, 80), from: head, state: 'work', at: new Date(now).toISOString() };
}

/** 방 하나의 차례가 끝난 것을 장부에 — 바뀌었으면 true. r: 상황판 방(lastReport·lastReportAt·turnOpen) */
async function settleRoom(git, dir, c, v, id, r, head, now) {
  const e = v.rooms[id]; if (!e) return false;
  if (!r) { if (e.state === 'work' && now - Date.parse(e.at) > 10 * 60e3) { e.state = 'none'; e.segs = (e.segs || []).concat([[e.from, head]]); return true; } return false; }
  e.sid = r.sessionId || e.sid; if (r.name) e.name = String(r.name).slice(0, 80);
  if (r.turnOpen) {
    delete e.idleAt;
    if (e.state === 'work') return false;
    e.from = head; e.state = 'work'; return true;   // 다시 일함 — 앞 구간은 segs(검증 전)·ok(검증함)에 남아 있고 사이에 낀 남의 커밋은 안 셈
  }
  const at = r.lastReportAt || 0;
  if (!at || at <= (e.seenAt || 0) || at < Date.parse(e.at)) {
    if (e.state !== 'work' || now - Date.parse(e.at) < 10 * 60e3) return false;
    if (!e.idleAt) { e.idleAt = now; return false; }
    if (now - e.idleAt < IDLE_MS) return false;
    delete e.idleAt; if (e.from !== head) e.segs = (e.segs || []).concat([[e.from, head]]).slice(-20);
    e.state = 'none'; return true;
  }
  delete e.idleAt;
  if (e.state !== 'work') e.from = head;   // 일하는 중을 못 보고 지나간 짧은 차례 — 그 사이 커밋은 «방 밖» 으로 셈(막는 쪽)
  e.seenAt = at;
  if (e.from !== head) e.segs = (e.segs || []).concat([[e.from, head]]).slice(-20);
  const segs = e.segs || [];
  const p = parse(r.lastReport), done = isDone(r.lastReport);
  let src = []; for (const [a, b] of segs) { const x = await commits(git, dir, c, a, b); if (x === null) { src = null; break; } src = src.concat(x); }
  delete e.now; delete e.note;
  if (done && p.verified) { e.ok = (e.ok || []).concat(segs).slice(-20); delete e.segs; e.state = 'ok'; e.note = p.verified; return true; }
  if (!done) { e.state = 'none'; return true; }   // ⏸·❌ — 커밋은 «방 밖 커밋» 으로 셈
  const dirty = !p.pending && src && !src.length ? await git(dir, ['status', '--porcelain'].concat(spec(c))) : '';
  if (!p.pending && src && !src.length && !dirty) { e.state = 'none'; return true; }
  e.state = 'wait'; if (p.pending) e.note = p.pending;
  let files = []; for (const [a, b] of segs) files = files.concat(lines(await git(dir, ['log', '--name-only', '--format=', a + '..' + b].concat(spec(c)))));
  const hit = files.find((f) => c.now.some((re) => re.test(f)));
  if (hit) e.now = hit;
  return true;
}

/** 묶음 검증 방 결과 — { done, raised, passed, problems, why } · 상태(v)를 고침 */
async function settleBatch(git, dir, c, v, r, now) {   // b.pin 이 있으면 out.release(이번 배포에 나갈 커밋) 또는 out.widen(고정 범위로는 못 나감 — 뒤 커밋까지 다시 검증)
  const b = v.batch, p = parse(r.lastReport), out = { passed: 0, problems: p.rows.filter((x) => !x.ok).length };
  out.rows = p.rows.filter((x) => (b.ids || [])[x.n - 1]).map((x) => ({ id: b.ids[x.n - 1], ok: x.ok, text: x.text }));
  const head = await git(dir, ['rev-parse', 'HEAD']);
  delete v.batch;
  const fail = (why) => { v.failHead = head; v.failWhy = why; out.why = why; return out; };
  if (!isDone(r.lastReport)) return fail('not-done');
  if (!p.rows.length) return fail('no-rows');
  (b.ids || []).forEach((id, i) => {
    const row = p.rows.find((x) => x.n === i + 1), e = v.rooms[id];
    if (row && row.ok && e && e.state === 'wait' && e.seenAt === (b.seen || {})[id]) { e.state = 'passed'; out.passed++; }
  });
  if (out.problems) return fail('problems');
  if ((b.ids || []).some((_, i) => !p.rows.some((x) => x.n === i + 1))) return fail('missing-rows');
  if (!p.commit) return fail('no-commit');
  let full = await git(dir, ['rev-parse', '--verify', '-q', p.commit + '^{commit}']);
  if (!full || !(await isAnc(git, dir, b.head, full)) || !(await isAnc(git, dir, full, head))) return fail('bad-commit');
  if (b.pin) {
    const s = await settlePin(git, dir, c, v.mark.commit, b, full, p); if (!s) return fail('git');
    Object.assign(out, s); full = s.release || b.pin; if (!v.on && full !== head) v.until = head;
    if (await isAnc(git, dir, full, v.mark.commit)) full = v.mark.commit;   // 기준은 뒤로 안 감
  } else {
  const during = await commits(git, dir, c, b.head, full); if (!during) return fail('git');
  out.commits = during.length; out.unseen = during.filter((h) => !p.mid.some((m) => h.startsWith(m))).length;
  if (out.unseen) { full = b.head; if (!v.on) v.until = head; }   // 끈 솔루션은 until 까지만 세므로 빠진 커밋이 들어오게
  }
  v.mark = { commit: full, at: new Date(now).toISOString(), room: r.id }; out.raised = true;
  delete v.failHead; delete v.failWhy;
  // 기준 안으로 들어간 방은 장부에서 뺌(기준 뒤 커밋은 저절로 다시 검증 전) · 일하는 중인 방은 그대로
  for (const [id, e] of Object.entries(v.rooms || {})) {
    if (e.state === 'work' || e.state === 'wait') continue;   // 일하는 중 · 묶음이 안 봤거나 도중에 다시 보고한 방은 남김
    const ends = (e.segs || []).concat(e.ok || []).map((x) => x[1]);
    let inside = true; for (const h of ends) if (!(await isAnc(git, dir, h, full))) { inside = false; break; }
    if (inside) delete v.rooms[id];
  }
  return out;
}

const DEPS_RE = /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|requirements[^/]*\.txt)$/;
/** 고정 커밋 뒤에 부품 목록이 바뀌었나 — 배포 사본은 작업 폴더의 부품(node_modules)을 쓰므로 옛 커밋이 새 부품으로 만들어짐 · git 실패도 true(막는 쪽) */
async function depsMoved(git, dir, pin, to) { const o = await git(dir, ['diff', '--name-only', pin, to]); return o === null || lines(o).some((f) => DEPS_RE.test(f)); }
/** 꼬리표(Board-Verify: <일 번호>)가 붙은 커밋 — 상황판이 연 검증·고치기 방이 고친 것 · qid 없으면 아무 번호나 */
async function tagged(git, dir, from, to, qid) { const o = await git(dir, ['log', '--format=%H', '-E', '--grep=^Board-Verify: ' + (qid ? String(qid).replace(/[^\w-]/g, '') : '[A-Za-z0-9_-]+') + '[[:space:]]*$', from + '..' + to]); return o === null ? null : lines(o); }
/**
 *  고친 것이 없고 · 뒤 커밋이 같은 파일을 안 건드렸고 · 부품도 그대로 → 고정 커밋 그대로
 *  그 밖 → 기준 커밋까지 모두 확인됐으면 기준 커밋(실제로 돌려 본 그 나무) · 하나라도 확인 안 됐으면 넓혀 다시 검증 */
async function settlePin(git, dir, c, mark, b, full, p) {
  if (!(await isAnc(git, dir, b.pin, full))) return null;
  const during = await commits(git, dir, c, b.pin, full), any = await tagged(git, dir, b.pin, full), mine = await tagged(git, dir, b.pin, full, b.qid);
  const f1 = await git(dir, ['diff', '--name-only', mark, b.pin].concat(spec(c))), f2 = await git(dir, ['diff', '--name-only', b.pin, full].concat(spec(c)));
  const after = await tagged(git, dir, full, 'HEAD');   // 기준 커밋 뒤에 또 고침 — 그 고침은 검사를 안 거쳤고, 빼고 내보내면 안 됨 → 넓혀 다시
  if (after === null) return null;
  if (!during || !any || !mine || f1 === null || f2 === null) return null;
  const fixed = p.fixed || [], ranged = new Set(lines(f1));
  const why = any.length || fixed.length || p.mid.length ? 'fixed' : !p.fixed && during.length ? 'no-line' : lines(f2).some((f) => ranged.has(f)) ? 'overlap' : (await depsMoved(git, dir, b.pin, full)) ? 'deps' : null;
  const out = { pin: b.pin, commits: during.length };
  if (after.length) return Object.assign(out, { widen: 'fixed-after', unseen: after.length });
  if (!why) return Object.assign(out, { release: b.pin });
  const unseen = during.filter((h) => !mine.includes(h) && !p.mid.concat(fixed).some((m) => h.startsWith(m))).length;
  return Object.assign(out, unseen ? { widen: why, unseen } : { release: full });
}

/** 끔 처리 — 끈 뒤에는 «끈 순간까지» 만 검증 전으로 셈. 다 따라오면 항목을 지움 → true */
async function drained(git, dir, c, v) {
  if (v.on) return false;
  const work = Object.values(v.rooms || {}).some((e) => e.state === 'work');
  if (work || v.batch) return false;
  const p = await pending(git, dir, c, v);
  return p.ok && p.n === 0 && !p.wait;
}

const waits = (v) => Object.entries((v && v.rooms) || {}).filter(([, e]) => e.state === 'wait').sort((a, b) => (a[1].seenAt || 0) - (b[1].seenAt || 0));
/** 고정 커밋 안에 커밋이 있는 «검증 전» 일만 — 고정이 없으면 전부 · git 실패는 null */
async function waitsTo(git, dir, c, v, pin) {
  const all = waits(v); if (!pin) return all;
  const out = [];
  for (const x of all) {
    let hit = false;
    for (const [a, b] of x[1].segs || []) { const cs = await commits(git, dir, c, a, b), late = await commits(git, dir, c, pin, b); if (!cs || !late) return null; if (cs.some((h) => !late.includes(h))) { hit = true; break; } }
    if (hit) out.push(x);
  }
  return out;
}
/** 지금 묶음을 넣을 까닭 — now | many | quiet | null */
function reason(v, p, o) {
  if (!v || v.batch || !p.ok) return null;
  const w = waits(v); if (!w.length && !p.n) return null;
  if (v.failHead && v.failHead === p.head) return null;   // 지난 묶음 뒤 바뀐 것 없음 — 같은 실패를 되풀이하지 않음(단추·배포는 됨)
  if (((v.days || {})[o.day] || 0) >= DAY_MAX) return null;
  if (w.some(([, e]) => e.now)) return 'now';
  if (w.length >= MANY) return 'many';
  return o.quiet && !o.queued ? 'quiet' : null;
}

module.exports = { tagged, depsMoved, waitsTo, IDLE_MS, DEF_FILE, conf, parse, commits, pending, started, settleRoom, settleBatch, drained, waits, reason, isDone, isFinal, STALL_MS, WAKE_AFTER_MS, WAKE_AGAIN_MS, WAKE_MAX, MAX_ITEMS, MANY, QUIET_MS, DAY_MAX };
