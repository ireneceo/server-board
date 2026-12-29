'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const MAX = 4;                     // 한 솔루션 안전 상한 — 실제로 몇 개인지는 자리(seats)·지금 여유가 정함 (D26)
const ROOM_MB = 500, SEAT_MB = 600, SEAT_MAX = 12;
const SKIP_MAX = 3, WAIT_MAX_MS = 30 * 60e3;   // 자리가 모자란 큰 일 — 이만큼 밀리면 새 방을 그만 열고 자리를 비움

/** 이 솔루션이 어떻게 도나 — 'one'(한 번에 하나씩 · 기본) | 'auto'(서버 여유·일 크기대로 — 사람이 고른 곳만) · 옛 값(개수): 1 → one, 2~4 → auto
 */
function mode(proj, st) {
  const v = [((st && st.parallel) || {})[proj.key], proj.parallel].find((x) => x === 'one' || x === 'auto' || (x !== null && x !== '' && typeof x !== 'boolean' && Number.isFinite(Number(x))));
  return v === 'auto' || Number(v) > 1 ? 'auto' : 'one';
}
const auto = (proj, st) => mode(proj, st) === 'auto';
/** 서버 자리 — 가벼운 일 1 · 보통 2 · 큰 일 3 을 몇까지 같이 받나 · 코어와 메모리(빌드 자리를 뺀 나머지)로 · config.json «laneSeats» 로 바꿈 */
function seats(cfg, totalMb, cpus) {
  const n = cfg && cfg.laneSeats; if (Number.isInteger(n) && n >= 0) return n;
  const t = totalMb || os.totalmem() / 1048576;
  return Math.max(0, Math.min((cpus || os.cpus().length) * 2, Math.floor((t - floorMb(cfg, t)) / SEAT_MB), SEAT_MAX));
}
/** mem-slot 이 보통 빌드(몫 3000MB)를 돌릴 수 있는 크기인가 — 늘 남기는 2400MB 를 빼고도 들어가야. 모자라면 빌드 상자가 작아져 빌드가 죽는다 · laneSeats 를 직접 정한 서버는 주인 뜻대로 */
const SLOT_RESERVE_MB = 2400, BUILD_MB = 3000;
function buildFits(cfg, totalMb) { return Number.isInteger(cfg && cfg.laneSeats) || (totalMb || os.totalmem() / 1048576) - SLOT_RESERVE_MB >= BUILD_MB; }
/** 검증 통과 표시가 저장소 전체에 하나인 솔루션인가 — 한 방의 통과가 옆 방 변경까지 덮는다. projects.json «sharedGate» 가 먼저, 없으면 표시 파일·멈춤 훅으로 알아냄(잘못 짚어도 한 방씩 쪽) */
function sharedGate(proj) {
  if (typeof proj.sharedGate === 'boolean') return proj.sharedGate;
  const d = path.join(proj.dir, '.claude');
  try { if (fs.readdirSync(d).some((f) => f.startsWith('.fable-gate'))) return true; } catch (_) { return false; }
  return ['settings.json', 'settings.local.json'].some((f) => { try { return /gate/i.test(JSON.stringify((JSON.parse(fs.readFileSync(path.join(d, f), 'utf8')).hooks || {}).Stop || '')); } catch (_) { return false; } });
}
/** 빌드가 설 자리로 남겨 두는 메모리 — 전체의 40% (1.5~3.9GB) · config.json «parallelFloorMb» 로 바꿈 */
function floorMb(cfg, totalMb) {
  const n = Number(cfg && cfg.parallelFloorMb);
  return n > 0 ? n : Math.max(1500, Math.min(3900, Math.round((totalMb || os.totalmem() / 1048576) * 0.4)));
}
const clean = (p) => String(p || '').trim().replace(/^\.\//, '').replace(/\/+$/, '');
/** 두 경로 묶음이 겹치나 — 같은 파일이거나 한쪽이 다른 쪽의 폴더. 겹친 경로 또는 null */
function overlap(a, b) {
  for (const x of a || []) for (const y of b || []) if (x === y || x.startsWith(y + '/') || y.startsWith(x + '/')) return x.length >= y.length ? x : y;
  return null;
}
const inRepo = (dir, p) => !!p && !p.startsWith('/') && !p.split('/').includes('..') && fs.existsSync(path.join(dir, p));
const PATH_RE = /\/?(?:[\w@.()[\]-]+\/)+[\w@.()[\]-]+\.[A-Za-z]\w{0,5}\b/g;
/** 이 일이 고칠 것 같은 파일 — { paths, sure } · sure = 선검사가 자신 있다고 한 것만 true */
function touchOf(proj, q, planFile) {
  const out = new Set(); let sure = false;
  const c = q.check || {};
  for (const p of c.touch || []) { const k = clean(p); if (inRepo(proj.dir, k)) out.add(k); }
  if (out.size && c.sure === 'high') sure = true;
  let plan = '';
  try { plan = fs.readFileSync(planFile, 'utf8').slice(0, 20000); } catch (_) { /* 계획 없음 */ }
  for (const p of (plan + '\n' + String(q.task || '').slice(0, 6000)).match(PATH_RE) || []) {
    let k = clean(p); if (k.startsWith(proj.dir + '/')) k = k.slice(proj.dir.length + 1);
    if (inRepo(proj.dir, k)) out.add(k);
  }
  return { paths: [...out].slice(0, 40), sure };
}
/** 혼자 받아야 하는 일 — 구조 표시(배포·검증·계획 단계·/명령 등) 또는 선검사가 solo 라고 한 것(DB 구조·운영 데이터·배포 실행)
 *  낱말로는 거의 안 가른다: «고객으로 로그인했는데 화면이…» 까지 혼자 일이 되어 켜도 한 방씩이었음(실제 대기열 16건 중 10건 — Fable 완료 검증 1)
 *  선검사 답이 없을 때만 분명한 말(마이그레이션·스키마 변경·운영 DB) */
const RISKY_RE = /마이그레이션|migrat(e|ion)|스키마\s*(변경|바꾸|추가|수정)|(alter|drop)\s+table|운영\s*(DB|데이터|서버)\s*(에|를|을)?\s*(쓰|고치|수정|변경|삭제|지우|반영)|운영\s*배포\s*(해|하고|실행)/i;
function soloItem(q) {
  if (q.gate || q.program || q.fableFid || q.direct || q.lock || q.autoTest || q.deployFix || q.todoCheck) return true;
  if (/^(verify|verify-setup|publish|bundle|audit|audit-fix|browsecheck|browsetodo):/.test(String(q.ref || ''))) return true;
  if (q.resumeSessionId) return false;   // 이어서 하는 방 — 그 방 기록으로 봄(답 글로 가르지 않음)
  const t = String(q.task || '');
  if (t.startsWith('/')) return true;
  if (q.check && typeof q.check.solo === 'boolean') return q.check.solo;
  return RISKY_RE.test((q.title || '') + '\n' + t);
}
/**
 * 지금 도는 방 옆에서 시작할 일 고르기
 *  items: 시작할 순서대로 [{ q, solo, busy, touch }] · running: [{ touch:{paths,sure}|null }] (혼자 일이 도는 중이면 부르기 전에 막음)
 *  돌려줌 { q, touch, size, skipped } 또는 { why, skipped } · skipped = 자리가 모자라 미룬 일
 *  · 혼자 받아야 할 일이 차례면 새 방을 더 열지 않는다 — 안 그러면 그 일이 영영 못 시작한다
 *  · 파일이 겹쳐 미룬 일의 파일은 뒤의 일도 못 가져간다(먼저 온 일이 계속 밀리지 않게)
 *  · 자리(free)보다 큰 일은 뒤의 가벼운 일이 앞질러도 됨 — 단 starved(여러 번·오래 밀림)면 새 방을 그만 열어 자리를 비움
 *  · 어느 파일인지 모르는 일은 둘째 방까지만 — 셋째부터는 모두 아는 것끼리
 */
function pick(items, running, free) {
  const room = free === undefined ? Infinity : free, skipped = [];
  const taken = running.flatMap((r) => (r.touch && r.touch.paths) || []);
  const blindRun = running.some((r) => !r.touch || !r.touch.sure);
  let why = null;
  for (const it of items) {
    if (it.busy) continue;                       // 그 방 자신이 일하는 중 — 끝나야 이어서
    if (it.solo) return { why: why || { kind: 'solo', q: it.q }, skipped };
    const t = it.touch || { paths: [], sure: false };
    if (it.topic) { why = why || { kind: 'topic', q: it.q, name: it.topic }; taken.push(...t.paths); continue; }   // 같은 화면을 다루는 방이 돌고 있음 — 그 방이 끝난 뒤 (D28)
    const hit = overlap(t.paths, taken);
    if (hit) { why = why || { kind: 'same', q: it.q, file: hit }; taken.push(...t.paths); continue; }
    if (running.length >= 2 && (blindRun || !t.sure)) { why = why || { kind: 'blind', q: it.q }; taken.push(...t.paths); continue; }
    if ((it.size || 2) > room) {
      skipped.push(it.q.qid);
      if (it.starved) return { why: { kind: 'starve', q: it.q }, skipped };
      why = why || { kind: 'seat', q: it.q, size: it.size || 2 }; taken.push(...t.paths); continue;
    }
    return { q: it.q, touch: t, size: it.size || 2, skipped };
  }
  return { why, skipped };
}
const starved = (q, now) => (q.laneSkips || 0) >= SKIP_MAX || (!!q.laneWaitAt && now - Date.parse(q.laneWaitAt) > WAIT_MAX_MS);
/** 묶음으로 붙일 일이 이 자리에도 맞나 */
const fits = (t, running) => !!t && t.sure && !overlap(t.paths, running.flatMap((r) => (r.touch && r.touch.paths) || []));

/** collab-guard 장부에서 이 방들이 고치고 아직 커밋 안 한 파일 — 저장소 안 경로 */
function ledgerFiles(ledger, ids, dir, dirty) {
  const set = new Set(ids), out = [];
  for (const [f, es] of Object.entries(ledger || {})) {
    if (!f.startsWith(dir + '/')) continue;
    const rel = f.slice(dir.length + 1);
    if (dirty.has(rel) && (es || []).some((e) => set.has(e.room) || set.has(e.root))) out.push(rel);
  }
  return out;
}
/** git status --porcelain --branch -z → 바뀐 파일 (--branch: 첫 줄 앞 빈칸이 잘려도 파일 이름이 안 밀리게) */
function parseDirty(out, prefix) {   // prefix = 솔루션 폴더가 저장소 안쪽 폴더일 때 그 앞부분
  const s = new Set(), a = String(out || '').split('\0');
  for (let i = 0; i < a.length; i++) { if (a[i].length < 4 || a[i].startsWith('## ')) continue; const f = a[i].slice(3), p = prefix || ''; if (f.startsWith(p)) s.add(f.slice(p.length)); if (/^[RC]/.test(a[i])) i++; }
  return s;
}
/** 자주 바뀌는 파일 — git log --name-only 글에서 min 번 넘게 나온 것(문서·작업기록 뺌) */
function parseHot(out, min) {
  const n = new Map();
  for (const l of String(out || '').split('\n')) if (l && !/\.md$|^\.claude\//.test(l)) n.set(l, (n.get(l) || 0) + 1);
  return [...n].filter((x) => x[1] >= (min || 5)).sort((a, b) => b[1] - a[1]).slice(0, 15).map((x) => x[0]);
}
/** 폴더 이름(3단계까지) — 선검사가 실제 있는 경로로 답하게 */
function dirsOf(out, max) {
  const n = new Map();
  for (const l of String(out || '').split('\n')) { const p = l.split('/'); for (let d = 1; d <= 3 && d < p.length; d++) { const k = p.slice(0, d).join('/'); n.set(k, (n.get(k) || 0) + 1); } }
  return [...n].filter(([k]) => !/(^|\/)(node_modules|dist|build|\.git)(\/|$)/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, max || 80).map((x) => x[0]).sort();
}
/** 서로 막힘 — events.jsonl 끝부분에서 15분 안에 같은 방에 3번 넘게 막힌 짝 { room, by, files } */
function blocked(text, now, sinceMs) {
  const m = new Map();
  for (const l of String(text || '').split('\n')) {
    if (!l) continue; let e; try { e = JSON.parse(l); } catch (_) { continue; }
    if (e.mode !== 'on' || e.tool === 'Bash' || !e.file || now - Date.parse(e.at) > (sinceMs || 15 * 60e3)) continue;
    for (const h of e.hits || []) if (h.kind === 'ga' && h.room) {
      const k = e.room + '>' + h.room, v = m.get(k) || { room: e.room, by: h.room, n: 0, files: new Set() };
      v.n++; v.files.add(e.file); m.set(k, v);
    }
  }
  return [...m.values()].filter((v) => v.n >= 3).map((v) => ({ room: v.room, by: v.by, files: [...v.files] }));
}

// ── 훅 — 솔루션·전역 설정에 아무것도 안 깔아도 방마다 붙인다(--settings) ──
function script(root, name) { return [path.join(root, 'bin', name), path.join(root, 'kit', 'bin', name)].find((f) => fs.existsSync(f)) || null; }
/** 전역 설정에 이미 걸린 것은 빼고(두 번 돌지 않게) 붙일 --settings — 없으면 [] */
function guardArgs(root, home, port, bashOnly) {
  let g = ''; try { g = JSON.stringify(JSON.parse(fs.readFileSync(path.join(home, '.claude', 'settings.json'), 'utf8')).hooks || {}); } catch (_) { /* 없음 */ }
  let on = false; try { on = JSON.parse(fs.readFileSync(path.join(root, 'collab-guard.json'), 'utf8')).mode === 'on'; } catch (_) { /* 없음 */ }   // 전역에 걸렸어도 «기록만» 이면 안 막음 — 이 방엔 막는 것을 붙인다
  const h = { PreToolUse: [], PostToolUse: [] };
  const add = (ev, matcher, n, t) => {
    const f = script(root, n); if (!f) return;
    h[ev].push({ matcher, hooks: [{ type: 'command', command: 'CG_MODE=on CG_PORT=' + Number(port || 8800) + " python3 -I '" + f.replace(/'/g, "'\\''") + "'", timeout: t }] });
  };
  if (bashOnly) { if (!g.includes('/collab-guard') || !on) add('PreToolUse', 'Bash', 'collab-guard', 5); return h.PreToolUse.length ? ['--settings', JSON.stringify({ hooks: h })] : []; }
  if (!g.includes('/collab-guard') || !on) { add('PreToolUse', 'Edit|Write|MultiEdit|NotebookEdit', 'collab-guard', 5); add('PreToolUse', 'Bash', 'collab-guard', 5); add('PostToolUse', 'Bash', 'collab-guard', 5); }
  if (!g.includes('/mem-slot-guard')) add('PreToolUse', 'Bash', 'mem-slot-guard', 10);
  return h.PreToolUse.length ? ['--settings', JSON.stringify({ hooks: h })] : [];
}
/** 검사 장치가 이 서버에서 실제로 막는지 — 임시 저장소에서 «A 가 고친 파일을 B 가 고침 → 거절» 등 · exec = (명령, 인자, 옵션, 콜백) · Promise<{ok, why}> */
function selfTest(root, exec) {
  const f = script(root, 'collab-guard'), ms = script(root, 'mem-slot-guard');
  if (!f || !ms) return Promise.resolve({ ok: false, why: 'files' });
  try { const m = JSON.parse(fs.readFileSync(path.join(root, 'collab-guard.json'), 'utf8')).mode; if (m !== 'on') return Promise.resolve({ ok: false, why: 'collab-guard.json mode=' + m }); } catch (_) { /* 설정 파일 없음 — 방마다 CG_MODE=on 으로 켬 */ }
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'lane-')), R = path.join(T, 'r'), file = path.join(R, 'f.txt');
  const env = Object.assign({}, process.env, { CG_DIR: path.join(T, 'l'), CG_CARDS: path.join(T, 'c.json'), CG_LIVE: path.join(T, 'live.json'), CG_CONF: path.join(T, 'x.json'), CG_MODE: 'on', CG_PID: '0', CG_ALLOW_TMP: '1' });
  const sh = (cmd, args, input) => new Promise((ok) => {
    const p = exec(cmd, args, { cwd: T, env, timeout: 15000 }, (e) => ok(e ? (typeof e.code === 'number' ? e.code : -1) : 0));
    if (input !== undefined) { p.stdin.on('error', () => {}); p.stdin.end(input); }
  });
  const a = 'aaaaaaaa', b = 'bbbbbbbb';
  const hook = (room, g, tool, ti) => sh('python3', ['-I', g], JSON.stringify({ session_id: room + '-0', hook_event_name: 'PreToolUse', tool_name: tool, cwd: R, tool_input: ti }));
  return (async () => {
    try {
      fs.mkdirSync(R); fs.writeFileSync(file, 'x\n');
      const G = ['-C', R, '-c', 'user.name=t', '-c', 'user.email=t@t'];
      for (const x of [['init', '-q'], ['add', '.'], ['commit', '-qm', 't']]) if (await sh('git', G.concat(x))) return { ok: false, why: 'git' };
      fs.writeFileSync(env.CG_LIVE, JSON.stringify({ at: Date.now(), rooms: { [a]: { status: 'busy' }, [b]: { status: 'busy' } } }));
      const one = await hook(a, f, 'Edit', { file_path: file, old_string: 'x', new_string: 'y' });
      fs.writeFileSync(file, 'y\n');
      const two = await hook(b, f, 'Edit', { file_path: file, old_string: 'y', new_string: 'z' });
      const sweep = await hook(b, f, 'Bash', { command: 'git add -A' });
      const build = await hook(b, ms, 'Bash', { command: 'npx vite build' });
      const ok = one === 0 && two === 2 && sweep === 2 && build === 2;
      return ok ? { ok } : { ok, why: 'guard ' + [one, two, sweep, build].join('/') };
    } catch (e) { return { ok: false, why: String(e.message || e).slice(0, 100) }; } finally { fs.rmSync(T, { recursive: true, force: true }); }
  })();
}
module.exports = { MAX, ROOM_MB, mode, auto, seats, buildFits, sharedGate, starved, floorMb, overlap, touchOf, RISKY_RE, soloItem, pick, fits, ledgerFiles, parseDirty, parseHot, dirsOf, blocked, guardArgs, selfTest, script };
