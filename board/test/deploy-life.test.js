// «운영 배포» 한 번 누름의 한 생애 — 누름 → 준비 방 → 멈춤·쉼·정기 점검·다시 누름 → 배포 명령
//
//   가짜는 claude 명령(방 목록·대화 기록)과 배포 명령(runner.check/start)뿐 — 대기열·일시정지·준비 방 판정은 진짜 코드
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { loadBoard } = require('./sandbox');

const realNow = Date.now.bind(Date); let skew = 0; Date.now = () => realNow() + skew;
{ const D = Date; global.Date = class extends D { constructor(...a) { if (a.length) super(...a); else super(D.now()); } }; global.Date.now = D.now; }   // new Date() 도 같은 시계 — 상황판이 적는 누른 시각이 앞당긴 시계와 어긋나지 않게
const st0 = global.setTimeout;
global.setTimeout = (fn, ms, ...a) => (/queueTick|gateUnpauseTick/.test(String(fn) + (fn && fn.name)) ? { unref() {}, ref() {} } : st0(fn, Math.min(ms, 5), ...a));   // 틱은 시험이 직접 돌림
const { board, sb } = loadBoard();
test.after(() => sb.cleanup());
const dir = path.join(sb.root, 'proj'), db = path.join(sb.root, 'agents.json');
const git = (...a) => execFileSync('git', ['-C', dir].concat(a), { encoding: 'utf8' }).trim();
git('init', '-q'); git('config', 'user.email', 't@t'); git('config', 'user.name', 't');
fs.writeFileSync(path.join(dir, 'deploy.sh'), '#!/bin/sh\n', { mode: 0o755 }); git('add', '-A'); git('commit', '-qm', 'one');
fs.writeFileSync(path.join(sb.home, 'dev-server', 'projects.json'), JSON.stringify([{ key: 'demo', name: 'Demo', dir, stateFile: 's.md', prodLabel: 'prod', deploy: { command: './deploy.sh --auto', prep: true } }]));
// 방을 기억하는 가짜 claude
fs.writeFileSync(path.join(sb.bin, 'claude'), `#!/usr/bin/env node
const fs=require('fs'),f=${JSON.stringify(db)},a=process.argv.slice(2);let d={n:0,now:0,list:[],log:[]};try{d=JSON.parse(fs.readFileSync(f))}catch(e){}
const save=()=>fs.writeFileSync(f,JSON.stringify(d));
if(a[0]==='agents'){console.log(JSON.stringify(d.list));process.exit(0)}
if(a[0]==='stop'){const x=d.list.find(x=>x.id===a[1]);if(x){delete x.pid;delete x.status;delete x.waitingFor;x.state='stopped'}d.log.push(['stop',a[1]]);save();process.exit(0)}
if(a[0]==='--bg'){const i=a.indexOf('--resume');let x;if(i>0){x=d.list.find(x=>x.sessionId===a[i+1]);d.log.push(['resume',x.id,a[i+2]])}else{d.n++;const id=('0000000'+d.n).slice(-8).replace(/^0/,'a');x={id,sessionId:id+'-0000-4000-8000-000000000000',cwd:${JSON.stringify(dir)},kind:'background',startedAt:d.now,name:a[a.indexOf('-n')+1]};d.list.push(x);d.log.push(['new',id,x.name])}
x.pid=99999000+d.n;x.status='busy';x.state='working';save();console.log('backgrounded · '+x.id);process.exit(0)}
if(a[0]==='auth'){console.log(JSON.stringify({loggedIn:true,authMethod:'claude.ai'}));process.exit(0)}
console.log('ok');`, { mode: 0o755 });

const A = () => JSON.parse(fs.readFileSync(db)), put = (d) => fs.writeFileSync(db, JSON.stringify(d));
const iso = () => new Date(Date.now()).toISOString();
const say = (id, text) => {   // 방이 한 차례를 끝내며 한 말
  const x = A().list.find((r) => r.id === id), f = board.transcriptPath(x.cwd, x.sessionId); fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.appendFileSync(f, JSON.stringify({ type: 'user', timestamp: iso(), message: { role: 'user', content: '일' } }) + '\n' + JSON.stringify({ type: 'assistant', timestamp: iso(), message: { role: 'assistant', model: 'm', stop_reason: 'end_turn', content: [{ type: 'text', text }] } }) + '\n');
};
const set = (id, o) => { const d = A(); Object.assign(d.list.find((r) => r.id === id), o); put(d); };
const end = (id, text) => { say(id, text); set(id, { status: 'idle', state: 'done' }); };
const perm = (id) => { const x = A().list.find((r) => r.id === id), f = board.transcriptPath(x.cwd, x.sessionId); fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.appendFileSync(f, JSON.stringify({ type: 'assistant', timestamp: iso(), message: { role: 'assistant', content: [{ type: 'tool_use', id: 't' + Date.now(), name: 'Bash', input: { command: 'curl board' } }] } }) + '\n'); set(id, { status: 'waiting', waitingFor: 'permission prompt' }); };
const S = () => board.loadState();
const preps = () => A().log.filter((x) => x[0] === 'new' && x[2] === '배포 준비').length;
const live = () => A().list.filter((x) => x.name === '배포 준비' && x.pid && x.status !== 'idle').length;

let runs = [], bad = [], pins = [];
board.runner.check = async (p, ctx) => (ctx && ctx.prepOk === false ? [{ code: 'prep', ok: false, text: '준비 방 ✅ 아님' }] : ctx && ctx.press && ctx.verify && ctx.verify.n ? [{ code: 'verify', ok: false, fixable: true, text: '검증 전' }] : bad);
board.runner.start = async (p, o) => { const s = S(); s.deployRuns = s.deployRuns || {}; s.deployRuns.demo = { runId: 'r' + runs.length, at: iso(), end: iso(), result: 'ok' }; board.saveState(s); runs.push(o.via); pins.push(o.pin ? o.pin.commit : null); return { ok: true, runId: 'r' }; };
async function tick(min) {
  for (let t = 0; t < Math.max(1, (min || 0) * 2); t++) { skew += 30000; const d = A(); d.now = Date.now(); put(d); await board.queueTick();
    assert.ok(live() <= 1, '일하는 준비 방은 언제나 하나까지');
  }
}
async function reset() { put({ n: (fs.existsSync(db) ? A().n : 0), now: Date.now(), list: [], log: [] }); runs = []; bad = []; pins = []; const s = S();
  Object.assign(s, { paused: {}, queue: [], asks: {}, parked: {}, completed: {}, userStopped: {}, deployAuto: {}, deployRuns: {}, deployStopped: {}, deployHold: {}, deployPrepOk: {}, laterResume: {}, limitResume: {}, autoResume: {} }); board.saveState(s); skew += 3600e3; }
let q = 0;
async function press() { const s = S(); s.deployAuto.demo = { pressedAt: iso(), by: '__OWNER__', n: 0 }; board.saveState(s); const item = { qid: 'gate' + (++q), project: 'demo', gate: 'deploy', runner: true, runnerBy: '__OWNER__', title: '배포', task: '/배포', createdAt: iso() };
  await board.pauseForGate(board.loadProjects ? board.loadProjects()[0] : { key: 'demo', dir }, item, '배포'); await tick(); return S().paused.demo && S().paused.demo.gateRoom; }

test('보통 — 누름 → 준비 방 하나 → ✅ → 배포 명령 한 번', async () => {
  await reset(); const id = await press(); assert.ok(id); await tick(4); assert.equal(runs.length, 0);
  end(id, '✅ 배포 준비 끝'); await tick(2); assert.deepEqual([runs.length, preps()], [1, 1]);
});

test('준비 방이 «…\\n\\n🕓 진행 중» 으로 쉼(12-26 16:32) — 고치는 방 없이 같은 방을 깨우고 ✅ 가 배포로', async () => {
  await reset(); const id = await press(); await tick(4);
  end(id, '주석 속 예시라 문제 없습니다. 결과를 기다립니다.\n\n🕓 진행 중 — health-check'); await tick(8);
  assert.ok(A().log.some((x) => x[0] === 'resume' && x[1] === id), '일시정지 중에도 그 방은 깨어남'); assert.ok(S().paused.demo.runnerPending);
  assert.equal(S().queue.filter((x) => x.deployUnblock).length, 0);
  end(id, '✅ 배포 준비 끝'); await tick(2); assert.deepEqual([runs.length, preps()], [1, 1]);
});

test('준비 중 정기 점검 시각(12-26 16:00) — 준비 방을 멈추지 않음', async () => {
  await reset(); const id = await press(); await tick(3);
  const r = await board.pauseForGate({ key: 'demo', dir }, { qid: 'chk', project: 'demo', gate: 'check', scheduled: true, steps: [], title: '정기 점검', createdAt: iso() }, '점검');
  assert.deepEqual(r.parked, []); assert.ok(A().list.find((x) => x.id === id).pid); assert.equal(S().parked[id], undefined);
  const s = S(); s.queue = s.queue.filter((x) => x.qid !== 'chk'); board.saveState(s);
  end(id, '✅ 배포 준비 끝'); await tick(2); assert.equal(runs.length, 1);
});

test('허락 창(12-27 04:33 · 2시간 40분) — 몇 분 안에 닫고 그 명령 없이 이어서 · 세 번째는 카드 한 장, 답하면 배포까지', async () => {
  await reset(); const id = await press(); await tick(3);
  for (let i = 0; i < 2; i++) { perm(id); await tick(4); const m = A().log.filter((x) => x[0] === 'resume'); assert.equal(m.length, i + 1); assert.match(m[i][2], /실행하지 않는다/); }
  perm(id); await tick(10);
  assert.equal(A().log.filter((x) => x[0] === 'resume').length, 2); assert.equal(Object.values(S().asks).filter((a) => a.room === id).length, 1);
  const s = S(); s.asks = {}; s.queue.push({ qid: 'reply1', project: 'demo', resumeSessionId: A().list[0].sessionId, resumeCwd: dir, task: '그 확인 없이 끝내', title: '답 이어서', createdAt: iso() }); board.saveState(s);
  await tick(3); end(id, '✅ 배포 준비 끝'); await tick(3); assert.deepEqual([runs.length, preps()], [1, 1]);
});

test('«작업 다시 시작» 으로 놓은 뒤(12-26 13:20) — 저절로 다시 쥐지 않고, 그 방에 답하면 ✅ 가 배포로', async () => {
  await reset(); const id = await press(); await tick(3); end(id, '⏸ 답 필요 — 이어서 끝낼까요?'); await tick(2);
  board.clearPause('demo'); await tick(2); assert.equal((S().paused.demo || {}).runnerPending, undefined);
  const s = S(); s.queue.push({ qid: 'reply2', project: 'demo', resumeSessionId: A().list[0].sessionId, resumeCwd: dir, task: '이어서', title: '답 이어서', createdAt: iso() }); board.saveState(s);
  await tick(3); assert.ok(S().paused.demo.runnerPending); end(id, '✅ 배포 준비 끝'); await tick(3); assert.deepEqual([runs.length, preps()], [1, 1]);
});

test('놓은 준비 방이 아직 일하는 중 — 저절로 다시 쥐지 않음', async () => {
  await reset(); await press(); await tick(3); board.clearPause('demo'); await tick(3); assert.equal(S().paused.demo, undefined);
});

test('멈춘 옛 준비 방 두고 다시 누름(12-27 08:53) — 옛 방은 되살아나지 않고 완료 목록으로', async () => {
  await reset(); const a = await press(); await tick(3);
  const sid = A().list[0].sessionId, s = S(); s.paused = {}; s.parked[sid] = { sessionId: sid, id: a, name: '배포 준비', project: 'demo', cwd: dir, forced: true }; s.queue.push({ qid: 'unpark1', project: 'demo', resumeSessionId: sid, fromPark: true, title: '이어서', task: 'x', createdAt: iso() }); board.saveState(s);
  execFileSync(path.join(sb.bin, 'claude'), ['stop', a]);
  const b = await press(); assert.notEqual(a, b); await tick(3);
  assert.equal(S().parked[sid], undefined); assert.ok(S().completed[sid]); assert.ok(!S().queue.some((x) => x.resumeSessionId === sid));
  end(b, '✅ 배포 준비 끝'); await tick(4); assert.equal(runs.length, 1); assert.equal(A().log.filter((x) => x[0] === 'resume').length, 0);
});

test('1시간 넘게 🕓 — 일시정지만 풀고 카드 한 장 · 고치는 방 없음 · 그 방이 나중에 ✅ 면 배포로', async () => {
  await reset(); const id = await press(); await tick(3);
  const wait = () => { const x = A().list.find((r) => r.id === id); if (x.status === 'busy') end(id, '🕓 진행 중 — 검사'); };
  for (let i = 0; i < 70 && S().paused.demo; i++) { wait(); await tick(1); }
  assert.equal(S().paused.demo, undefined); assert.equal(S().queue.filter((x) => x.deployUnblock).length, 0);
  assert.equal(Object.values(S().asks).filter((a) => /1시간 넘게/.test(a.title)).length, 1);
  set(id, { pid: 99999001, status: 'busy', state: 'working' }); await tick(1); assert.ok(S().paused.demo.runnerPending);
  end(id, '✅ 배포 준비 끝'); await tick(3); assert.deepEqual([runs.length, preps()], [1, 1]);
});

test('같은 커밋을 방금 준비함 — 준비 방 없이 실행 · 커밋·막음·시간·지난 실행이 다르면 새로', async () => {
  await reset(); const h = git('rev-parse', 'HEAD'), hash = board.runner.scriptsHash(board.runner.conf({ key: 'demo', dir, deploy: { command: './deploy.sh --auto', prep: true } })), now = Date.now();
  const ok = { commit: h, scriptsHash: hash, room: 'x', at: new Date(now - 60000).toISOString() }, mk = (o, e) => Object.assign({ deployPrepOk: { demo: Object.assign({}, ok, o) } }, e);
  assert.equal(board.prepReusable(mk(), 'demo', h, hash, now), true);
  assert.equal(board.prepReusable(mk(), 'demo', 'other', hash, now), false); assert.equal(board.prepReusable(mk(), 'demo', h, 'other', now), false);
  assert.equal(board.prepReusable(mk(), 'demo', h, hash, now + 61 * 60000), false);
  assert.equal(board.prepReusable(mk({}, { deployHold: { demo: { r1: {} } } }), 'demo', h, hash, now), false);
  assert.equal(board.prepReusable(mk({}, { deployRuns: { demo: { at: new Date(now).toISOString(), result: 'fail' } } }), 'demo', h, hash, now), false);
  const s = S(); s.deployPrepOk = { demo: { ...ok, at: iso() } }; board.saveState(s); await press(); await board.gateUnpauseTick(); await tick(1); assert.deepEqual([runs.length, preps()], [1, 0]);
});

test('준비 방이 막음(⏸)으로 끝남 — 예전처럼 고치는 방 하나 · 배포 안 함', async () => {
  await reset(); const id = await press(); await tick(3); const s = S(); s.deployHold = { demo: { ['r' + id]: { hid: 'r' + id, room: id, reason: '위험', at: iso() } } }; board.saveState(s);
  bad = [{ code: 'hold', ok: false, text: '막음' }]; end(id, '⏸ 막음'); await tick(2);
  assert.equal(runs.length, 0); assert.equal(A().log.filter((x) => x[0] === 'new' && x[2] === '배포 막힘 풀기').length + S().queue.filter((x) => x.deployUnblock).length, 1);
});

const unchecked = [{ code: 'unchecked', ok: false, text: '확인 안 된 일 1개' }];
test('놓였다 다시 쥔 배포 — 그 사이 끝난 일이 확인 전이면 배포 안 함 · 안 놓인 배포는 누를 때 확인했으니 그대로', async () => {
  await reset(); let id = await press(); await tick(3); bad = unchecked; end(id, '✅ 배포 준비 끝'); await tick(2); assert.equal(runs.length, 1);
  await reset(); id = await press(); await tick(3); end(id, '⏸ 답 필요 — 이어서?'); await tick(1); board.clearPause('demo');
  const s = S(); s.queue.push({ qid: 'reply3', project: 'demo', resumeSessionId: A().list[0].sessionId, resumeCwd: dir, task: '이어서', title: '답', createdAt: iso() }); board.saveState(s);
  await tick(3); assert.ok(S().paused.demo.retaken); bad = unchecked; end(id, '✅ 배포 준비 끝'); await tick(3);
  assert.equal(runs.length, 0); assert.ok(Object.values(S().asks).some((a) => /배포 안 함/.test(a.title))); assert.equal(board.livePrepId(S(), 'demo', Date.now()), null);
});

test('일시정지만 풀린 배포 — «배포 그만두기» 가 되고, 그 뒤 방이 깨어나 ✅ 여도 배포 안 함', async () => {
  await reset(); const id = await press(); await tick(3); const s = S(); delete s.paused.demo; board.saveState(s);
  assert.ok(board.deployCancelable(S(), 'demo')); const c = S(); assert.ok(board.deployBookCancel(c, { key: 'demo', name: 'Demo', dir }, '__OWNER__').ok); board.saveState(c);
  await tick(2); end(id, '✅ 배포 준비 끝'); await tick(3); assert.equal(runs.length, 0);
});

test('옛 준비 방에 보낸 사람 답 — 일하는 중에는 멈추지 않고 차례가 끝난 뒤 정리', async () => {
  await reset(); const a = await press(); await tick(3); const s = S(); s.paused = {}; board.saveState(s); skew += 60000;
  const s2 = S(); s2.deployAuto.demo = { pressedAt: iso(), by: '__OWNER__', n: 0 }; board.saveState(s2);
  await tick(2); assert.ok(A().list[0].pid, '일하는 중 — 그대로'); end(a, '✅ 답함'); await tick(2); assert.ok(S().completed[A().list[0].sessionId]);
});

const all = async (min) => { for (let i = 0; i < Math.max(1, min * 2); i++) { await tick(0); await board.scheduleTick(); await board.deployAutoTick(); } };
const stops = (id) => A().log.filter((x) => x[0] === 'stop' && x[1] === id).length;
const checks = () => S().queue.filter((x) => x.gate === 'check').length + ((S().paused.demo || {}).gate === 'check' ? 1 : 0);
const slot = () => Object.values(S().schedules)[0];
async function bookedVerify(inMin) {   // «배포» → 검증이 먼저 → 검증 방이 일하는 중 · inMin 분 뒤 정기 점검(시험 시간대 서울)
  await reset();
  for (const [f, t] of [['scripts/verify-split.json', JSON.stringify({ paths: ['src'], ignore: [], nowPaths: ['auth'], fastNote: '빌드', batch: '전체 검사' })], ['.claude/commands/개발완료.md', 'x'], ['.claude/commands/개발시작.md', 'x']]) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), t); }
  git('add', '-A'); try { git('commit', '-qm', 'conf'); } catch (_) {}
  const mark = git('rev-parse', 'HEAD');
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true }); fs.writeFileSync(path.join(dir, 'src/a.js'), 'v' + Date.now()); git('add', '-A'); git('commit', '-qm', 'src');
  const at = new Date(Date.now() + inMin * 60000), s = S();
  s.qStarted = {}; s.verifySplit = { demo: { on: true, at: iso(), since: iso(), mark: { commit: mark }, rooms: {} } };
  s.schedules = { s1: { sid: 's1', project: 'demo', kind: 'check', time: new Date(at.getTime() + 9 * 3600e3).toISOString().slice(11, 16), days: [], on: true, createdAt: iso(), steps: ['devdone', 'devstart'] } };
  board.saveState(s);
  assert.ok(await board.verifyDeployStart(board.loadProjects()[0], { by: '__OWNER__' }));
  await all(3); const id = (S().qStarted[S().deployAuto.demo.pending.fixQid] || {}).id; assert.ok(id, '검증 방이 열림'); return id;
}
const passed = (id) => end(id, '✅ 완료\n1 | 통과 | 됨\n도중 커밋 확인: 없음\n검증 기준 커밋: ' + git('rev-parse', 'HEAD'));

test('예약된 검증이 도는 중 정기 점검 시각(12-31 16:15) — 검증 방을 안 멈추고 점검은 미룸 · 통과하면 배포 · 그 뒤 점검', async () => {
  const id = await bookedVerify(10); await all(50);   // 시각이 지나고 30분(«놓침» 기준)도 넘김
  assert.equal(stops(id), 0, '검증 방을 멈추지 않음'); assert.ok(A().list.find((x) => x.id === id).pid); assert.equal(checks(), 0);
  assert.match(slot().held.why, /배포가 먼저/); assert.equal(slot().lastRunAt, undefined);
  passed(id); await all(6); assert.equal(preps(), 1); assert.equal(checks(), 0, '배포 준비 중에도 점검은 안 끼어듦');
  end(A().list.find((x) => x.name === '배포 준비').id, '✅ 배포 준비 끝'); await all(4); assert.equal(runs.length, 1);
  await all(2); assert.equal(slot().held, undefined); assert.match(slot().lastResult, /기다린 뒤/); assert.ok(slot().lastRunAt);
});

test('검증이 통과 못 해 배포가 접힘 — 점검이 바로 이어짐(영영 밀리지 않음)', async () => {
  const id = await bookedVerify(5); await all(10); assert.equal(stops(id), 0); assert.ok(slot().held);
  end(id, '❌ 막힘\n1 | 문제 | 안 됨\n검증 기준 커밋: 없음'); await all(5);
  assert.equal((S().deployAuto.demo || {}).pending, undefined); assert.equal(runs.length, 0); assert.ok(slot().lastRunAt); assert.match(slot().lastResult, /기다린 뒤/);
});

test('6시간 넘게 안 끝남 — 그 밤 점검은 건너뜀, 까닭이 결과 줄에 · 검증 방이 묻는 중이어도 안 멈춤', async () => {
  const id = await bookedVerify(5); await all(10); perm(id); await all(5); assert.equal(stops(id), 0); assert.ok(slot().held);
  set(id, { status: 'busy', waitingFor: undefined }); const s = S(); s.deployAuto.demo.pressedAt = new Date(Date.now() + 3 * 3600e3).toISOString(); board.saveState(s);   // 그 사이 다시 누른 것처럼
  skew += 6 * 3600e3; await board.scheduleTick(); assert.match(slot().lastResult, /^건너뜀 — .*배포가 먼저/); assert.equal(slot().held, undefined); assert.equal(stops(id), 0);
});

test('상황판이 멈춰 둔 시간은 예약 6시간에서 뺌 · 주인이 건 일시정지는 그대로 셈', async () => {
  const id = await bookedVerify(600), sid = A().list.find((x) => x.id === id).sessionId; let s = S(); const now = Date.now(), ch = s.deployAuto.demo, age = board.bookAge(ch, now);
  s.parked[sid] = { id, sessionId: sid, project: 'demo', why: '정기 점검', at: new Date(now).toISOString() }; s.paused = { demo: { gate: 'check' } };
  assert.equal(board.bookHeldTick(s, 'demo', now), true); assert.equal(board.bookAge(ch, now + 3600e3), age, '멈춘 동안 안 늘어남');
  assert.ok(board.deployBooked(s, [], 'demo').until > Date.parse(ch.pressedAt) + 6 * 3600e3 - 1);
  s.parked = {}; s.paused = {}; assert.equal(board.bookHeldTick(s, 'demo', now + 3600e3), true); assert.equal(board.bookAge(ch, now + 2 * 3600e3), age + 3600e3);
  assert.equal(board.bookAge({ pressedAt: new Date(now - 20 * 3600e3).toISOString(), heldMs: 30 * 3600e3 }, now), 14 * 3600e3, '더해 주는 것도 6시간까지');
  s.parked[sid] = { id, sessionId: sid, project: 'demo', at: iso() }; s.paused = { demo: { mode: 'park' } }; assert.equal(board.bookHeldTick(s, 'demo', now), false, '주인 일시정지는 셈');
});

test('누르지 않은 묶음 검증이 도는 중 정기 점검 시각(12-30 16:15 · 방 4f513073 을 1시간 멈춤) — 검증이 끝난 뒤 점검', async () => {
  const id = await bookedVerify(10); const s = S(); s.deployAuto = {}; board.saveState(s);
  await all(50); assert.equal(stops(id), 0); assert.equal(checks(), 0); assert.match(slot().held.why, /묶음 검증/);
  passed(id); await all(3); assert.match(slot().lastResult, /기다린 뒤/); assert.equal(runs.length, 0, '안 눌렀으니 배포는 안 함');
});

test('멈춘 단계·까닭·다음 할 일 한 줄 — 어떤 멈춤이든 셋이 다 있음 · 잘 가는 중이면 없음', () => {
  const f = board.deployStall, M = 1024;
  const you = [{ phase: 'booked', kind: 'verify', step: 'ask' }, { phase: 'booked', kind: 'unblock', step: 'paused' }, { phase: 'bookstop', stage: 'verify', why: '묶음 검증을 통과 못 함 (방 x · 문제 1개)' }, { phase: 'bookstop', stage: 'prep', why: '준비까지만' },
    { phase: 'bookstop', passed: true, why: 'x' }, { phase: 'bookstop', closed: true, why: '그만두기' }, { phase: 'prep', block: { why: 'paused' } }, { phase: 'prep', block: { why: 'slow' } }, { phase: 'ask' }, { phase: 'fail', runner: true, result: 'fail', cause: { title: '빌드 실패', where: 'Building frontend', line: 'x', hint: '고치기' } }, { phase: 'fail', runner: true, result: 'unknown' }, { phase: 'fail', room: 'r' }];
  const auto = [{ phase: 'booked', kind: 'verify', step: 'queue' }, { phase: 'booked', kind: 'verify', step: 'parked' }, { phase: 'booked', kind: 'verify', step: 'stuck' }, { phase: 'booked', kind: 'verify', step: 'work', n: 2 }, { phase: 'limit' }, { phase: 'prep', block: { why: 'deployElsewhere', other: 'POS' } },
    { phase: 'run', runner: true, pending: true, mem: { avail: 2 * M, need: 3 * M } }, { phase: 'run', runner: true, pending: true, chk: { who: ['검사'] } }, { phase: 'fail', runner: true, result: 'fail', cause: { title: '끊김', where: 'Sync' }, fix: { auto: { kind: 'retry' } } }];
  for (const [who, list] of [['you', you], ['auto', auto]]) for (const d of list) { const r = f(d, ''); assert.ok(r && r.stage && r.why && r.next, JSON.stringify(d)); assert.equal(r.who, who, JSON.stringify(d)); }
  for (const d of [null, { phase: 'booked', kind: 'verify', step: 'run' }, { phase: 'booked', kind: 'verify', step: 'soon' }, { phase: 'prep' }, { phase: 'run', runner: true }, { phase: 'done' }]) assert.equal(f(d, ''), null);
  assert.equal(f(you[9], '').stage, 'Building frontend');
});

// ── 배포 범위 고정 — 준비 방 없는 솔루션 · 배포 스크립트가 DEPLOY_PIN_COMMIT 을 받음 ──
const pinned = (fn) => async () => { const pj = path.join(sb.home, 'dev-server', 'projects.json'), keep = fs.readFileSync(pj, 'utf8'); fs.writeFileSync(pj, keep.replace('"prep":true', '"prep":false'));
  fs.writeFileSync(path.join(dir, 'deploy.sh'), '#!/bin/sh\n# DEPLOY_PIN_COMMIT\n', { mode: 0o755 }); git('add', '-A'); try { git('commit', '-qm', 'pin'); } catch (_) {}
  try { await fn(); } finally { fs.writeFileSync(pj, keep); } };
const add = (f, msg) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), 'x' + Math.random()); git('add', '-A'); git('commit', '-qm', msg || f); return git('rev-parse', 'HEAD'); };
const rep = (id, o) => end(id, ['✅ 완료', '1 | 통과 | 됨', '검증 기준 커밋: ' + git('rev-parse', 'HEAD'), '도중 커밋 확인: ' + (o.mid || '없음')].concat(o.fixed === undefined ? [] : ['고친 커밋: ' + o.fixed]).join('\n'));
const V1 = () => S().verifySplit.demo, qid = () => S().deployAuto.demo.pending.fixQid;
const nextRoom = async (old) => { await all(4); const id = (S().qStarted[qid()] || {}).id; assert.ok(id && id !== old, '새 검증 방'); return id; };

test('검증 중 다른 방이 커밋 + 정기 점검 시각 — 누른 때의 커밋만 나가고, 뒤 커밋은 다음 배포의 검증 전으로 남음', pinned(async () => {
  const id = await bookedVerify(10), pin = S().deployAuto.demo.pin.commit; assert.equal(pin, git('rev-parse', 'HEAD')); assert.equal(V1().batch.pin, pin);
  const late = add('src/late.js'); await all(40); assert.equal(stops(id), 0); assert.ok(slot().held);
  rep(id, { fixed: '없음' }); await all(6);
  assert.deepEqual(pins, [pin], '한 번 · 누른 때의 커밋'); assert.equal(V1().mark.commit, pin); assert.notEqual(late, pin);
  const x = await board.verifyCtx(board.loadProjects()[0]); assert.equal(x.n, 1, '뒤 커밋은 검증 전'); 
}));

test('검증 방이 고침 — 고침만 있으면 고침까지 나감 · 꼬리표를 빼먹어도 «고친 커밋» 줄로 · 둘 다 없으면 새 검증', pinned(async () => {
  let id = await bookedVerify(600); let fix = add('src/fix.js', 'fix\n\nBoard-Verify: ' + qid()); rep(id, { fixed: fix.slice(0, 10) }); await all(4); assert.deepEqual(pins, [fix]);
  id = await bookedVerify(600); fix = add('src/fix2.js', 'fix'); rep(id, { fixed: fix }); await all(4); assert.deepEqual(pins, [fix]);
  id = await bookedVerify(600); fix = add('src/fix3.js', 'fix'); rep(id, {}); const id2 = await nextRoom(id); assert.equal(pins.length, 0, '고침이 빠진 채 나가지 않음'); assert.equal(V1().last.widen, 'no-line');
  assert.equal(S().deployAuto.demo.pin.commit, fix); rep(id2, { fixed: '없음' }); await all(4); assert.deepEqual(pins, [fix]);
}));

test('고침 사이에 남의 커밋 — 확인 안 했으면 넓혀 다시 검증 · 확인해 적었으면 그대로 나감', pinned(async () => {
  let id = await bookedVerify(600); add('src/other.js'); let fix = add('src/f4.js', 'fix\n\nBoard-Verify: ' + qid()); rep(id, { fixed: fix }); const id2 = await nextRoom(id);
  assert.equal(pins.length, 0); assert.equal(V1().last.widen, 'fixed'); assert.equal(S().deployAuto.demo.pin.commit, fix); rep(id2, { fixed: '없음' }); await all(4); assert.deepEqual(pins, [fix]);
  id = await bookedVerify(600); const o = add('src/other2.js'); fix = add('src/f5.js', 'fix\n\nBoard-Verify: ' + qid()); rep(id, { fixed: fix, mid: o }); await all(4); assert.deepEqual(pins, [fix]);
}));

test('뒤 커밋이 같은 파일을 고침(결함이 가려질 수 있음)·부품 목록을 바꿈 — 고정 커밋만 내지 않고 넓혀 다시 검증', pinned(async () => {
  for (const [f, why] of [['src/a.js', 'overlap'], ['package-lock.json', null]]) {
    const id = await bookedVerify(600), pin = S().deployAuto.demo.pin.commit; const o = add(f); if (!why) add('src/z.js'); rep(id, { fixed: '없음' }); const id2 = await nextRoom(id);
    assert.equal(V1().last.widen, why || 'deps'); assert.equal(pins.length, 0); assert.notEqual(S().deployAuto.demo.pin.commit, pin); rep(id2, { fixed: '없음' }); await all(4); assert.deepEqual(pins, [git('rev-parse', 'HEAD')]); void o;
  }
}));

test('준비 방 있는 솔루션 · 고정을 못 받는 스크립트 — 고정 안 함(전과 같음)', async () => {
  await bookedVerify(600); assert.equal(S().deployAuto.demo.pin, undefined); assert.equal(V1().batch.pin, undefined);
  await pinned(async () => { fs.writeFileSync(path.join(dir, 'deploy.sh'), '#!/bin/sh\n', { mode: 0o755 }); await bookedVerify(600); assert.equal(S().deployAuto.demo.pin, undefined); })();
});

test('고정 배포가 검사에 걸림 → 고친 방 ✅ → 고침만 더해 다시 검증하고 저절로 배포 · 그 사이 남의 커밋은 안 섞임', pinned(async () => {
  const pj = path.join(sb.home, 'dev-server', 'projects.json'); fs.writeFileSync(pj, fs.readFileSync(pj, 'utf8').replace('"prep":false', '"prep":false,"autoRetry":true,"gateFiles":["gate/*.js"]'));
  const id = await bookedVerify(600), pin = S().deployAuto.demo.pin.commit, real = board.runner.start;
  board.runner.start = async (p, o) => { pins.push(o.pin.commit); const s = S(), run = { runId: 'f' + Date.now(), key: 'demo', at: iso(), end: iso(), via: 'button', by: '__OWNER__', result: 'fail', command: 'x', log: '/dev/null', commit: o.pin.commit, pinned: { at: o.pin.at }, scriptsHash: board.runner.scriptsHash(board.runner.conf(p)), markerBefore: iso(), cause: { kind: 'gate', title: '검사', items: [], hint: '' } }; s.deployRuns = { demo: run }; board.saveState(s); board.runnerDone(p, run); return { ok: true, runId: run.runId }; };
  rep(id, { fixed: '없음' }); await all(3); board.runner.start = real; assert.deepEqual(pins, [pin]);
  const fq = S().deployAuto.demo.pending; assert.equal(fq.kind, 'fix'); assert.match((S().queue.find((q) => q.qid === fq.fixQid) || {}).task || 'Board-Verify', /Board-Verify/);
  await all(6); const fr = (S().qStarted[fq.fixQid] || {}).id; assert.ok(fr, '고치는 방이 열림');
  const fix = add('src/gatefix.js', 'fix\n\nBoard-Verify: fix'); add('src/other9.js'); end(fr, '✅ 완료\n고침'); await all(8);
  const pd = S().deployAuto.demo.pending; assert.equal(pd.kind, 'verify'); assert.equal(pd.ack, true); assert.equal(S().deployAuto.demo.pin.commit, fix);
  const id2 = await nextRoom(id); rep(id2, { fixed: '없음' }); await all(5); assert.deepEqual(pins, [pin, fix]);
}));

test('기준 커밋 뒤에 또 고친 것이 있으면 빼고 내보내지 않음 — 넓혀 다시 검증', pinned(async () => {
  const id = await bookedVerify(600), pin = git('rev-parse', 'HEAD'), fix = add('src/after.js', 'fix\n\nBoard-Verify: ' + qid());
  end(id, '✅ 완료\n1 | 통과 | 됨\n검증 기준 커밋: ' + pin + '\n도중 커밋 확인: 없음\n고친 커밋: 없음'); await nextRoom(id); assert.equal(pins.length, 0); assert.equal(V1().last.widen, 'fixed-after'); assert.equal(S().deployAuto.demo.pin.commit, fix);
}));

test('고정 배포가 실패한 뒤 새 커밋이 있고 다시 누름 — 지난 고정이 아니라 지금 커밋으로 검증 전을 세어 묶음 검증부터 · 새 고정 = 지금 커밋', pinned(async () => {
  await reset(); const http = require('http'); const pj = board.loadProjects()[0], old = git('rev-parse', 'HEAD'); const s = S();
  s.verifySplit = { demo: { on: true, at: iso(), since: iso(), mark: { commit: old }, rooms: {} } }; s.deployAuto = { demo: { pressedAt: iso(), by: '__OWNER__', n: 0, pin: { commit: old, at: iso() } } }; board.saveState(s);
  const now = add('src/again.js'); await new Promise((r) => board.server.listen(0, '127.0.0.1', r));
  const body = await new Promise((ok, no) => { const q = http.request({ host: '127.0.0.1', port: board.server.address().port, path: '/api/projects/demo/deploy', method: 'POST', agent: false, headers: { host: 'localhost:8800', origin: 'http://localhost:8800', 'content-type': 'application/json' } }, (r) => { let d = ''; r.on('data', (c) => d += c); r.on('end', () => ok(d)); }); q.on('error', no); q.end(JSON.stringify({ typed: pj.key })); });
  board.server.close(); assert.equal(JSON.parse(body).verifyFirst, true, body); assert.equal(S().deployAuto.demo.pin.commit, now);
}));
