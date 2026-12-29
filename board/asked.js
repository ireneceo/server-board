'use strict';
const fs = require('fs');
const path = require('path');

const NOTE_RE = /^\s*(?:- (?:이 솔루션의 배포 묶음\(tar 등 산출물\)은 상황판이|Deploy bundles for this project are built by one session)[^\n]*|\[(?:(?:상황판 — 이 폴더는 여러 방이 동시에|Board — several sessions may edit this folder)[\s\S]*?(?:오류는 5초 뒤 다시\.|wait 5 seconds and retry\.)|(?:시작 전 선검사|Pre-start check|Pre-check)\][^\n]*|(?:이 일: 단계 \d+\/\d+[^\n]*? — 끝나면 보고에|This task: stage \d+\/\d+[^\n]*? — end the report with)[^\n]*\]|(?:이 일: 팀원 |This task: proposed by team member )[^\n]*\]|(?:재발 \d+번째\] 같은 문제를 이미|Repeat #\d+\] this same problem was already)[^\n]*|(?:바로 진행 — 디자이너|Direct start — designer|데이터 잠금 — 디자이너|Data lock — designer task|Data lock — task from a designer)[^\n]*\]|(?:이 솔루션은 «검증은 묶어서 따로» 로 켜져 있음|This project has «verify in batches» on)[\s\S]*?(?:못 돌린 검사를 통과했다고 쓰지 않는다\.|Never claim checks you did not run\.)))[ \t]*(?:(?:\r?\n)+|$)/;
function bare(t) { let s = String(t || ''), m; while ((m = NOTE_RE.exec(s))) s = s.slice(m[0].length); return s; }
const BATCH_RE = /^\s*\[(?:상황판 묶음 배정|Board — batch of)/;
const clean = (t) => bare(t).trim();

function open(file) {
  const items = new Map();   // qid → { qid, project, task, title, at }
  const rooms = new Map();   // 방 번호 → { room, qids, task, project, at }
  const used = new Set();    // 방이 생긴 qid
  let filled = false;
  function take(o) {
    if (o.k === 'q' && o.qid) items.set(o.qid, Object.assign({}, items.get(o.qid), o));
    else if (o.k === 'r' && o.room) { rooms.set(o.room, o); (o.qids || []).forEach((q) => used.add(q)); }
    else if (o.k === 'filled') filled = true;
  }
  let raw = ''; try { raw = fs.readFileSync(file, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  for (const l of raw.split('\n')) { if (!l) continue; try { take(JSON.parse(l)); } catch (_) { /* 쓰다 끊긴 줄 */ } }
  let torn = !!raw && !raw.endsWith('\n');
  function put(list) {   // 파일에 쓴 뒤에만 기억 — 못 썼으면 다음 저장 때 다시 시도
    if (!list.length) return;
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    fs.appendFileSync(file, (torn ? '\n' : '') + list.map((o) => JSON.stringify(o)).join('\n') + '\n', { mode: 0o600 });
    torn = false; list.forEach(take);
  }
  /** 대기열 — 처음 보거나 글·제목이 바뀐 것만 쌓는다. 이미 있는 방에 보내는 답·이어서는 «시킨 일» 이 아니라 뺀다 */
  function queue(list) {
    const add = [];
    for (const q of list || []) {
      if (!q || !q.qid || q.resumeSessionId || q.handoverFrom || !String(q.task || '').trim()) continue;
      const had = items.get(q.qid), task = String(q.task), title = q.titlePending ? undefined : q.title;
      if (had && had.task === task && (!title || had.title === title) && (!q.saidRaw || had.said === q.saidRaw)) continue;
      add.push({ k: 'q', qid: q.qid, project: q.project, task, title: title || (had && had.title) || q.title, said: q.saidRaw || (had && had.said) || undefined, at: (had && had.at) || q.createdAt || new Date().toISOString() });
    }
    put(add);
  }
  /** 방이 시작함 — 어느 글(묶음이면 여럿)로 */
  function start(room, qids, more) {
    if (!room) return;
    put([Object.assign({ k: 'r', room, qids: (qids || []).filter((q) => items.has(q)), at: new Date().toISOString() }, more || {})]);
  }
  /** 이 방에 시킨 글 — 없으면 '' */
  function of(room) {
    const r = rooms.get(room); if (!r) return '';
    const ts = (r.qids || []).map((q) => items.get(q)).filter(Boolean).map((x) => clean(x.task));
    return ts.length > 1 ? ts.map((t, i) => (i + 1) + '. ' + t).join('\n\n') : ts[0] || clean(r.task);
  }
  /** 처음 한 말 그대로 — 상의에서 넘긴 일은 상의 창에 사람이 쓴 말(said) · 나머지는 of 와 같음 */
  function said(room) {
    const r = rooms.get(room), ts = r ? (r.qids || []).map((q) => items.get(q)).filter(Boolean) : [];
    if (!ts.some((x) => x.said)) return of(room);
    return ts.length > 1 ? ts.map((x, i) => (i + 1) + '. ' + (x.said || clean(x.task))).join('\n\n') : ts[0].said;
  }
  // 이어서 그 방에 덧붙인 말 — 찾기에만 씀(파일은 접수 기록 log/날짜.log 가 원본, 켤 때 한 번 읽음)
  const after = new Map(), SAY_RE = /"action":"(?:reply-queued|reply|note-queued|note-now)"/;
  function say(o) {
    if (!o || !o.id || typeof o.text !== 'string' || !/^(?:reply-queued|reply|note-queued|note-now)$/.test(o.action) || /^(?:agent|room|system|board)/.test(String(o.by || ''))) return;
    const t = o.text.split(/\n+\[📎/)[0].trim(); if (t.length < 2 || /^\[(상황판|Board)/.test(t) || /^(?:올린 질문\(|이 방의 질문|작업기록\(|Session log)/.test(t)) return;
    const l = after.get(o.id) || []; if (!l.includes(t)) { l.push(t.slice(0, 8000)); after.set(o.id, l.slice(-60)); }
  }
  function loadSays(dir) {
    let fl = []; try { fl = fs.readdirSync(dir).filter((f) => /^\d{4}-\d\d-\d\d\.log$/.test(f)).sort(); } catch (_) { return; }
    for (const f of fl) for (const l of fs.readFileSync(path.join(dir, f), 'utf8').split('\n')) if (SAY_RE.test(l)) { try { say(JSON.parse(l)); } catch (_) { /* 끊긴 줄 */ } }
  }
  /** 방 없이 끝난 글(대기열에서 빠짐·다른 일에 합쳐짐) — 새것 먼저 */
  function loose(skip) {
    return [...items.values()].filter((x) => !used.has(x.qid) && !skip.has(x.qid)).sort((a, b) => String(b.at).localeCompare(String(a.at)));
  }
  /**
   * 처음 한 번 — 지난 접수 기록(log/날짜.log)에서 되살린다. 접수 줄엔 번호가 없지만 번호가 접수 시각(ms, 36진수)이라
   *   같은 솔루션에서 3초 안 가장 가까운 줄로 맞춘다.
   */
  function fillFromLogs(dir) {
    if (filled) return null;
    const adds = [], starts = [], direct = [];
    let files = []; try { files = fs.readdirSync(dir).filter((f) => /^\d{4}-\d\d-\d\d\.log$/.test(f)).sort(); } catch (_) { /* 새 설치 */ }
    for (const f of files) for (const l of fs.readFileSync(path.join(dir, f), 'utf8').split('\n')) {
      if (!/"action":"(queue-add|queue-auto-start|start)"/.test(l)) continue;
      let o; try { o = JSON.parse(l); } catch (_) { continue; }
      if (o.action === 'queue-add' && o.task) adds.push({ t: Date.parse(o.at), o });
      else if (o.action === 'queue-auto-start' && o.ok && o.id && o.qid && !o.gate) starts.push({ qid: o.qid, room: o.id, project: o.project, name: o.name, at: o.at });
      else if (o.action === 'start' && o.ok && o.id && o.task) (o.fromQueue ? starts : direct).push({ qid: o.fromQueue, room: o.id, project: o.project, name: o.name, task: o.task, at: o.at });
    }
    const out = [], hit = new Set();
    for (const s of starts) {
      const t = parseInt(s.qid, 36); let b = null;
      for (const a of adds) { const d = a.t - t; if (d >= 0 && d < 3000 && a.o.project === s.project && (!b || d < b.d)) b = { a, d }; }
      if (b) hit.add(b.a);
      const task = b ? b.a.o.task : s.task;
      if (!task || rooms.has(s.room)) continue;
      if (!items.has(s.qid)) out.push({ k: 'q', qid: s.qid, project: s.project, task, title: s.name, at: b ? b.a.o.at : s.at, old: true });
      out.push({ k: 'r', room: s.room, qids: [s.qid], project: s.project, at: s.at, old: true });
    }
    for (const s of direct) if (!rooms.has(s.room)) out.push({ k: 'r', room: s.room, qids: [], task: s.task, project: s.project, at: s.at, old: true });
    // 방을 못 찾은 접수 — 지금 대기 중인 것(이미 쌓임)은 빼고 글만 남긴다
    for (const a of adds) if (!hit.has(a) && ![...items.values()].some((x) => x.project === a.o.project && x.task === a.o.task)) out.push({ k: 'q', qid: 'old' + a.t.toString(36), project: a.o.project, task: a.o.task, at: a.o.at, old: true });
    put(out.concat([{ k: 'filled', at: new Date().toISOString() }]));
    return { items: out.filter((o) => o.k === 'q').length, rooms: out.filter((o) => o.k === 'r').length };
  }
  /**
   * 대화 기록이 아직 있는 방의 처음 지시로 채움 — 원글 기록이 없는 방(터미널·상황판이 바로 연 방)과 묶음 방(접수 기록엔 첫 일만 이어짐).
   * list = [{ room, project, text, at }]
   */
  function fillFromPrompts(list) {
    const out = [], left = loose(new Set()).map((x) => ({ qid: x.qid, project: x.project, t: clean(x.task) })).filter((x) => x.t.length >= 10);
    for (const p of list) {
      if (!p.room || !String(p.text || '').trim()) continue;
      const inside = BATCH_RE.test(p.text) ? left.filter((x) => x.project === p.project && p.text.includes(x.t)).map((x) => x.qid) : [];
      const had = rooms.get(p.room);
      if (had && !inside.length) continue;
      out.push({ k: 'r', room: p.room, project: p.project, qids: ((had && had.qids) || []).concat(inside), task: inside.length ? undefined : p.text, at: p.at || new Date().toISOString() });
    }
    put(out);
    return out.length;
  }
  return { queue, start, of, said, say, loadSays, later: (room) => after.get(room) || [], fillFromPrompts, has: (room) => rooms.has(room), loose, fillFromLogs, size: () => ({ items: items.size, rooms: rooms.size }) };
}
const squash = (s) => String(s || '').toLowerCase().replace(/\s+/g, '');
/** 찾은 자리 — 0 처음 한 말에 그대로(띄어쓰기·줄바꿈 무시) · 1 처음 한 말에 낱말 모두 · 2 이름·방 번호 · 3 보고 글까지 합쳐서 · -1 없음 (index.html srchRank 와 같게) */
function rank(q, said, name, rest) {
  const p = squash(q); if (!p) return 3;
  const words = String(q).toLowerCase().split(/\s+/).filter(Boolean).slice(0, 40), all = (t) => words.every((w) => t.includes(w));
  const s = String(said || '').toLowerCase(), n = String(name || '').toLowerCase();
  if (squash(s).includes(p)) return 0;
  if (s && all(s)) return 1;
  if (n && (squash(n).includes(p) || all(n))) return 2;
  return all(s + '\n' + n + '\n' + String(rest || '').toLowerCase()) ? 3 : -1;
}
/** 화면에 보일 «처음 한 말» — 글자를 바꾸지 않는다(자르면 cut) · 상황판이 AI 에게 쓴 지시문·명령은 빈 값
 *  by: me 사람이 쓴 말 · agent 작업방·상황판이 적은 일 · consult 상의 창이 정리한 글(사람이 쓴 말이 안 남은 옛 일) */
function view(text, origin, isSaid) {
  let t = String(text || '').trim(), by = origin === 'agent' || origin === 'board' ? 'agent' : 'me';
  if (!t || /^\[(상황판|Board)/.test(t) || /^\/\S+\s*$/.test(t)) return undefined;
  const c = t.search(/\n\n\[(?:참고 — 💬 상의 대화 기록|Reference — 💬 chat transcript)/); if (c > 0 && !isSaid) { t = t.slice(0, c).trim(); by = 'consult'; }
  const a = t.match(/^[^\n]{0,160}(?:의 이 질문에 [^\n]* 가 답했어:|answered this question from [^\n]*:)\n[\s\S]*\n\n(?:[^\n]{1,40} 답|[^\n]{1,40}'s answer): ([\s\S]*?)\n\n(?:이 답대로 진행|Proceed according to this answer)/); if (a) { t = a[1].trim(); by = 'me'; }
  const at = t.search(/\n+\[📎/); if (at > 0) t = t.slice(0, at).trim();
  return { t: t.length > 600 ? t.slice(0, 600) : t, cut: t.length > 600 || undefined, by };
}
module.exports = { open, clean, bare, rank, view, NOTE_RE };
