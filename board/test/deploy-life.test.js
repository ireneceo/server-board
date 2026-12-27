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

let runs = [], bad = [];
board.runner.check = async (p, ctx) => (ctx && ctx.prepOk === false ? [{ code: 'prep', ok: false, text: '준비 방 ✅ 아님' }] : bad);
board.runner.start = async (p, o) => { const s = S(); s.deployRuns = s.deployRuns || {}; s.deployRuns.demo = { runId: 'r' + runs.length, at: iso(), end: iso(), result: 'ok' }; board.saveState(s); runs.push(o.via); return { ok: true, runId: 'r' }; };
async function tick(min) {
  for (let t = 0; t < Math.max(1, (min || 0) * 2); t++) { skew += 30000; const d = A(); d.now = Date.now(); put(d); await board.queueTick();
    assert.ok(live() <= 1, '일하는 준비 방은 언제나 하나까지');
  }
}
async function reset() { put({ n: (fs.existsSync(db) ? A().n : 0), now: Date.now(), list: [], log: [] }); runs = []; bad = []; const s = S();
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
