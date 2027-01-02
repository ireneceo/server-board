'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { execFileSync } = require('child_process');
const { loadBoard } = require('./sandbox');

const { board, sb } = loadBoard();
test.after(() => sb.cleanup());
// «배포 이어서» 가 0.3초 뒤로 예약하는 대기열 확인은 돌리지 않는다 — 서버가 바쁘면 다음 경우와 겹쳐 가끔 깨졌음(여기서는 verifyTick 을 직접 부름)
{ const st = global.setTimeout; global.setTimeout = (fn, ms, ...a) => (fn && fn.name === 'queueTick' ? { unref() {}, ref() {} } : st(fn, ms, ...a)); }
const VSP = require('../verify-split');
const dir = path.join(sb.root, 'proj');
const git = (...a) => execFileSync('git', ['-C', dir].concat(a), { encoding: 'utf8' }).trim();
const put = (f, t) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), t); };
let nC = 0;
const commit = (f) => { put(f, 'v' + (++nC) + '\n'); git('add', '-A'); git('commit', '-qm', f + ' ' + nC); return git('rev-parse', 'HEAD'); };
git('init', '-q'); git('config', 'user.email', 't@t'); git('config', 'user.name', 't');
put('deploy.sh', '#!/bin/sh\nexit 0\n'); fs.chmodSync(path.join(dir, 'deploy.sh'), 0o755);
put('scripts/verify-split.json', JSON.stringify({ paths: ['src', 'scripts'], ignore: ['src/version.json'], nowPaths: ['(^|/)auth', 'migrations/'], fastNote: '빌드 1번', batch: '전체 검사' }));
commit('src/a.js');
const proj = { key: 'demo', name: 'Demo', dir, stateFile: 'session-state.md', prodLabel: '운영', verifySplit: 'scripts/verify-split.json', deploy: { command: './deploy.sh --auto', prep: true } };
fs.writeFileSync(path.join(sb.home, 'dev-server', 'projects.json'), JSON.stringify([proj]));

const T0 = Date.now();
let clock = T0;
const V = () => (board.loadState().verifySplit || {}).demo;
const reset = (on) => { const s = board.loadState(); s.queue = []; s.qStarted = {}; s.asks = {}; s.paused = {}; s.deployAuto = {}; s.deployStopped = {}; s.completed = {}; s.verifySplit = { demo: { on: on !== false, at: new Date(clock).toISOString(), since: new Date(clock).toISOString(), mark: { commit: git('rev-parse', 'HEAD') }, rooms: {} } }; board.saveState(s); };
const room = (id, rep, o) => Object.assign({ id, sessionId: 's-' + id, name: '일 ' + id, project: 'demo', kind: 'background', cwd: dir, turnOpen: false, status: { code: 'done' }, lastReport: rep, lastReportAt: (clock += 1000), startedAt: T0 }, o || {});
const begin = (id) => { const s = board.loadState(); VSP.started(s.verifySplit.demo, id, '일 ' + id, git('rev-parse', 'HEAD'), T0 - 1000); board.saveState(s); };
const tick = (rooms, now) => board.verifyTick({ rooms }, [proj], now || clock);
const blocked = async () => { const x = await board.verifyCtx(proj); return !x.ok || x.n > 0 || x.wait > 0; };
const gate = async (via) => (await board.runner.check(proj, { via, verify: await board.verifyCtx(proj) })).find((x) => x.code === 'verify');
const openBatch = async (id) => {   // 대기열의 묶음을 연 것처럼
  const q = board.loadState().queue.find((x) => /^verify:/.test(x.ref || '')); assert.ok(q, '묶음이 대기열에 있음');
  const full = await board.verifyBatchOpen(proj, q);
  const s = board.loadState(); s.queue = s.queue.filter((x) => x.qid !== q.qid); s.qStarted[q.qid] = { id, at: new Date(clock).toISOString() }; board.saveState(s);
  return full;
};

test('설정 파일 — 없으면·틀리면 켤 수 없고, 켠 뒤 망가지면 배포를 막음', async () => {
  assert.equal(VSP.conf({ dir }).ok, true, '기본 자리면 projects.json 에 안 적어도 찾음');
  assert.equal(VSP.conf({ dir: sb.root }), null);
  assert.equal(VSP.conf({ dir, verifySplit: 'x.json' }).err, 'nofile');
  assert.equal(VSP.conf({ dir, verifySplit: '../x.json' }).err, 'path');
  assert.equal(VSP.conf(proj).ok, true);
  reset(); const f = path.join(dir, proj.verifySplit), old = fs.readFileSync(f, 'utf8');
  fs.writeFileSync(f, '{'); assert.equal((await gate('button')).ok, false); assert.ok(!(await gate('button')).fixable);
  fs.writeFileSync(f, old); assert.equal((await gate('button')).ok, true);
});

test('보고 줄 — 줄 머리만 · 코드 묶음 안은 안 셈', () => {
  const p = VSP.parse('✅\n- **[검증함]** 로그인 실호출\n본문 [검증 전] 인용\n```\n[검증 전] 예시\n1 | 통과 | x\n```\n1 | 통과 | a\n- 2 | 문제 | b\n검증 기준 커밋: `abcdef1234`');
  assert.equal(p.verified, '로그인 실호출'); assert.equal(p.pending, undefined);
  assert.deepEqual(p.rows.map((x) => x.ok), [true, false]); assert.equal(p.commit, 'abcdef1234');
});

test('막는 것 · 안 막는 것 — 터미널·⏸ 방 커밋은 막음, 문서·ignore 는 안 막음, 버튼·자동·정기 같음', async () => {
  reset(); assert.equal(await blocked(), false);
  commit('docs/x.md'); commit('src/version.json'); assert.equal(await blocked(), false);
  commit('src/a.js');
  for (const via of ['button', 'auto', 'schedule']) { const g = await gate(via); assert.equal(g.ok, false, via); assert.equal(g.fixable, true); }
  reset(); begin('aaaa0001'); commit('src/b.js');
  await tick([room('aaaa0001', '⏸ 답 필요 — 물음')]);
  assert.equal(V().rooms.aaaa0001.state, 'none'); assert.equal(await blocked(), true); assert.equal(V().pend.outside, 1);
});

test('[검증함] 방 범위는 안 막음 · 그 사이 남의 검증 전 커밋은 그대로 막음', async () => {
  reset(); begin('aaaa0002'); commit('src/auth.js');
  await tick([room('aaaa0002', '✅ 완료\n[검증함] 로그인 전부')]);
  assert.equal(V().rooms.aaaa0002.state, 'ok'); assert.equal(await blocked(), false);
  reset(); begin('aaaa0003'); begin('aaaa0004'); commit('src/auth.js'); commit('src/c.js');
  await tick([room('aaaa0003', '✅ 완료\n[검증함] 됨'), room('aaaa0004', '✅ 완료')]);
  assert.equal(await blocked(), true, '겹친 범위는 빼지 않음');
});

test('답 받고 다시 일한 방 — 사이에 낀 터미널 커밋은 [검증함] 에 안 들어감', async () => {
  reset(); begin('aaaa0005'); commit('src/a.js');
  await tick([room('aaaa0005', '⏸ 물음')]);
  commit('src/term.js');
  await tick([room('aaaa0005', '⏸ 물음', { turnOpen: true })]);
  commit('src/a.js');
  await tick([room('aaaa0005', '✅ 완료\n[검증함] 다시')]);
  const x = await board.verifyCtx(proj); assert.equal(x.n, 1);
});

test('표지를 빼먹어도 검증 전 · 바로 검증할 경로면 기다리지 않고 맨 앞 묶음', async () => {
  reset(); begin('aaaa0006'); commit('src/x.js'); await tick([room('aaaa0006', '✅ 완료')]);
  assert.equal(V().rooms.aaaa0006.state, 'wait'); assert.equal(V().batch, undefined, '방금 끝나 아직 한가하지 않음');
  begin('aaaa0007'); commit('src/auth/login.js');
  const s = board.loadState(); s.queue.push({ qid: 'h1', project: 'demo', task: '사람 일', createdAt: new Date().toISOString() }); board.saveState(s);
  await tick([room('aaaa0006', '✅ 완료', { lastReportAt: clock }), room('aaaa0007', '✅ 완료\n[검증 전] 로그인 문구')]);
  assert.equal(V().rooms.aaaa0007.now, 'src/auth/login.js'); assert.equal(V().batch.why, 'now');
  assert.match(board.loadState().queue[0].ref, /^verify:/);
  await tick([]); assert.ok(V().batch, '바로 검증 묶음은 사람 일에 양보하지 않음');
});

test('한가해서 넣은 묶음은 사람 일에 양보 · 5개 쌓이면 양보 안 함', async () => {
  reset(); begin('aaaa0008'); commit('src/y.js'); const r = room('aaaa0008', '✅ 완료'); await tick([r]);
  await tick([r], clock + VSP.QUIET_MS + 60e3); assert.equal(V().batch.why, 'quiet');
  const s = board.loadState(); s.queue.push({ qid: 'h2', project: 'demo', task: '사람 일', createdAt: new Date().toISOString() }); board.saveState(s);
  await tick([r]); assert.equal(V().batch, undefined); assert.deepEqual(board.loadState().queue.map((q) => q.qid), ['h2']);
  for (let i = 1; i <= 4; i++) { begin('bbbb000' + i); commit('src/m' + i + '.js'); await tick([r, room('bbbb000' + i, '✅ 완료')]); }
  assert.equal(V().batch.why, 'many'); await tick([r]); assert.equal(V().batch.why, 'many');
});

test('묶음 결과 — 문제·빠진 줄·엉뚱한 해시면 기준 그대로, 다 통과하면 열림', async () => {
  const run = async (rep) => {
    reset(); const m0 = V().mark.commit; begin('cccc0001'); commit('src/k.js'); const r = room('cccc0001', '✅ 완료\n[검증 전] k'); await tick([r]);
    { const s = board.loadState(); board.verifyQueue(s, proj, 'hand'); board.saveState(s); }
    const q = await openBatch('dddd0001');
    assert.match(q.task, /1\. «일 cccc0001»/); assert.match(q.task, /전체 검사/);
    await tick([r, room('dddd0001', rep(git('rev-parse', 'HEAD')))]);
    return { raised: V().mark.commit !== m0, v: V(), blocked: await blocked() };
  };
  let x = await run((h) => '✅ 끝\n1 | 문제 | 깨짐\n검증 기준 커밋: ' + h); assert.equal(x.raised, false); assert.equal(x.blocked, true); assert.equal(x.v.last.problems, 1);
  await tick([], clock + VSP.QUIET_MS * 2); assert.equal(V().batch, undefined, '바뀐 것 없으면 같은 실패를 되풀이하지 않음');
  x = await run(() => '✅ 끝\n1 | 통과 | 됨\n검증 기준 커밋: ' + 'deadbeef'.repeat(5)); assert.equal(x.v.last.fail, 'bad-commit'); assert.equal(x.blocked, true);
  x = await run((h) => '✅ 끝\n검증 기준 커밋: ' + h); assert.equal(x.v.last.fail, 'no-rows'); assert.equal(x.blocked, true);
  x = await run((h) => '❌ 막힘\n1 | 통과 | 됨\n검증 기준 커밋: ' + h); assert.equal(x.blocked, true);
  x = await run((h) => '✅ 끝\n1 | 통과 | 됨\n검증 기준 커밋: ' + h); assert.equal(x.raised, true); assert.equal(x.blocked, false); assert.deepEqual(x.v.rooms, {});
});

test('묶음 방이 잠깐 섰을 때(«진행 중 —»·일시정지)는 끝으로 안 봄 — 묶음이 둘이 되지 않음 · 한 시간 멈추면 끝', async () => {
  reset(); begin('cccc0009'); commit('src/k9.js'); const r = room('cccc0009', '✅ 완료'); await tick([r]);
  { const s = board.loadState(); board.verifyQueue(s, proj, 'hand'); board.saveState(s); }
  const front = board.verifyView(board.loadState(), proj); assert.equal(front.batch.front, true); assert.equal(front.batch.room, undefined);
  await openBatch('dddd0009'); const qid = V().batch.qid;
  const mid = room('dddd0009', '진행 중 — 결과 파일을 확인하고 이어 갑니다.');
  await tick([r, mid]); const k10 = commit('src/k10.js'); await tick([r, mid]);
  assert.equal(V().batch.qid, qid); assert.equal(V().last, undefined); assert.equal(board.loadState().queue.length, 0);
  const pass = room('dddd0009', '✅\n1 | 통과 | 됨\n검증 기준 커밋: ' + git('rev-parse', 'HEAD') + '\n도중 커밋 확인: ' + k10);
  { const s = board.loadState(); s.parked = { 's-dddd0009': { id: 'dddd0009', sessionId: 's-dddd0009', project: 'demo' } }; board.saveState(s); }
  await tick([r, mid], clock + VSP.STALL_MS * 2); assert.equal(V().batch.qid, qid, '일시정지로 멈춘 방은 오래돼도 그대로');
  assert.equal(board.verifyView(board.loadState(), proj).batch.parked, true);
  { const s = board.loadState(); s.parked = {}; board.saveState(s); }
  await tick([r, pass]); assert.equal(V().last.raised, true); assert.equal(await blocked(), false);
  // 정말 죽은 방
  begin('cccc0008'); commit('src/k8.js'); const r8 = room('cccc0008', '✅ 완료'); await tick([r8]);
  { const s = board.loadState(); board.verifyQueue(s, proj, 'hand'); board.saveState(s); }
  await openBatch('dddd0008'); const dead = room('dddd0008', '진행 중 — 빌드'), gone = board.loadState(); gone.completed['s-dddd0008'] = { id: 'dddd0008', sessionId: 's-dddd0008', project: 'demo' }; board.saveState(gone);   // 사람이 완료 처리한 방
  await tick([r8, dead], clock + VSP.STALL_MS + 5000); assert.equal(V().last.fail, 'not-done'); assert.equal(await blocked(), true);
  { const s = board.loadState(); delete s.completed['s-dddd0008']; board.saveState(s); }
});

test('보고 없이 끊긴 묶음 방 — 실패로 치지 않고 깨움(두 번) · 자동 점검이 방금 세운 순간은 멈춤이 아님 · 눌러 둔 배포는 그대로 (2026-12-31 WorkApp)', async () => {
  const edit = (fn) => { const s = board.loadState(); fn(s); board.saveState(s); }, off = { code: 'off' };
  reset(); edit((s) => { s.stopInfo = {}; s.laterResume = {}; }); begin('cccc0018'); commit('src/k18.js'); const r = room('cccc0018', '✅ 완료'); await tick([r]);
  edit((s) => board.verifyQueue(s, proj, 'hand')); await openBatch('dddd0018'); const qid = V().batch.qid;
  const mid = room('dddd0018', '이제 순찰 결과만 남았습니다.', { status: off }), t = clock + VSP.STALL_MS + 5000;
  // ① 62분째 검사하던 방을 자동 점검이 막 세움 → 아직 아무것도 안 함
  edit((s) => { s.stopInfo = { 's-dddd0018': { by: 'doctor-release', at: new Date(t - 2000).toISOString() } }; });
  await tick([r, mid], t); assert.equal(V().batch.qid, qid); assert.equal(V().last, undefined); assert.equal(board.loadState().queue.length, 0);
  // ② 정말 조용히 끊김 → 같은 방을 깨움(대기열) · 묶음은 살아 있음
  edit((s) => { s.stopInfo = {}; });
  await tick([r, mid], t); assert.equal(V().batch.qid, qid); assert.equal(V().last, undefined);
  let q = board.loadState().queue; assert.equal(q.length, 1); assert.equal(q[0].resumeSessionId, 's-dddd0018');
  await tick([r, mid], t + VSP.STALL_MS); assert.equal(V().batch.qid, qid, '깨우기가 줄 서 있는 동안은 기다림'); assert.equal(board.loadState().queue.length, 1);
  { const keep = JSON.stringify(board.loadState()); await tick([r, mid], t + VSP.STALL_MS * 3); assert.equal(V().last.fail, 'not-done', '세 시간 넘게 시작 못 하면 끝내고 알림'); board.saveState(Object.assign(board.loadState(), JSON.parse(keep))); }
  edit((s) => { s.queue = []; });
  await tick([r, mid], t + VSP.WAKE_AGAIN_MS + 5000); assert.equal(V().batch.wakes.length, 2); edit((s) => { s.queue = []; });
  // ③ 두 번 깨워도 그대로면 새 검증으로 한 번 바꿈 — 눌러 둔 배포도 따라감
  edit((s) => { s.deployAuto = { demo: { n: 0, pressedAt: new Date(t).toISOString(), pending: { kind: 'verify', fixQid: qid } } }; });
  await tick([r, mid], t + VSP.WAKE_AGAIN_MS * 2 + 10000);
  assert.equal(V().last.fail, 'stuck'); assert.notEqual(V().batch.qid, qid); assert.equal(board.loadState().deployAuto.demo.pending.fixQid, V().batch.qid);
  edit((s) => { s.deployAuto = {}; s.laterResume = {}; }); reset();
});

test('묶음 도중 새로 끝난 일은 안 본 것 — 기준이 앞서 가도 막힘', async () => {
  reset(); begin('cccc0002'); commit('src/k.js'); const r = room('cccc0002', '✅ 완료'); await tick([r]);
  { const s = board.loadState(); board.verifyQueue(s, proj, 'hand'); board.saveState(s); }
  await openBatch('dddd0002');
  begin('cccc0003'); commit('src/late.js'); const late = room('cccc0003', '✅ 완료'); await tick([r, late]);
  await tick([r, late, room('dddd0002', '✅\n1 | 통과 | 됨\n검증 기준 커밋: ' + git('rev-parse', 'HEAD'))]);
  assert.equal(V().last.raised, true); assert.equal(await blocked(), true); assert.deepEqual(Object.keys(V().rooms), ['cccc0003']);
});

test('통과한 방을 «완료 처리» 해도 검증 전으로 되돌아가지 않음 · 완료 처리된 일하던 방은 셈', async () => {
  reset(); begin('ffff0001'); commit('src/z.js'); const r = room('ffff0001', '✅ 완료'); await tick([r]);
  { const s = board.loadState(); s.verifySplit.demo.rooms.ffff0001.state = 'passed'; s.completed['s-ffff0001'] = { id: 'ffff0001', sessionId: 's-ffff0001', project: 'demo', report: '✅ 완료', confirmedAt: new Date(clock + 5000).toISOString() }; board.saveState(s); }
  await tick([]); assert.equal(V().rooms.ffff0001.state, 'passed');
  { const s = board.loadState(); s.verifySplit.demo.rooms.ffff0001.state = 'work'; board.saveState(s); }
  await tick([]); assert.equal(V().rooms.ffff0001.state, 'wait');
});

test('끄기 — 끈 순간까지는 계속 막고, 그 뒤 커밋은 안 셈 · 빠르게 시작한 방은 끝날 때까지 셈', async () => {
  reset(); begin('eeee0001'); commit('src/q.js');
  { const s = board.loadState(); Object.assign(s.verifySplit.demo, { on: false, until: git('rev-parse', 'HEAD') }); board.saveState(s); }
  const last = commit('src/q2.js'); const r = room('eeee0001', '✅ 완료'); await tick([r]);
  assert.equal(V().until, last); assert.equal(await blocked(), true);
  commit('src/normal.js');
  { const s = board.loadState(); board.verifyQueue(s, proj, 'hand'); board.saveState(s); }
  await openBatch('dddd0003');
  await tick([r, room('dddd0003', '✅\n1 | 통과 | 됨\n검증 기준 커밋: ' + git('rev-parse', 'HEAD'))]);
  await tick([r]); assert.equal(V(), undefined, '다 비면 기록을 지움'); assert.equal(await board.verifyCtx(proj), undefined);
});

test('묶음 검증은 혼자 연다 — 뒤의 작은 일이 딸려 들어가 사라지지 않음 · 보통 일끼리는 그대로 묶음', () => {
  reset(); commit('src/wb.js'); const s = board.loadState();
  board.verifyQueue(s, proj, 'hand');
  s.queue.push({ qid: 'w1', project: 'demo', title: '버튼 글자', task: '버튼 글자 고쳐 줘' }, { qid: 'w2', project: 'demo', title: '간격', task: '간격 줄여 줘' });
  const pj = Object.assign({ batch: 3 }, proj), all = () => true, vq = s.queue.find((q) => /^verify:/.test(q.ref || ''));
  assert.ok(vq); assert.equal(board.withBatch(s, pj, vq, all).batch, undefined, '검증이 맨 앞이어도 혼자');
  const two = board.withBatch(s, pj, s.queue.find((q) => q.qid === 'w1'), all);
  assert.deepEqual(two.batch.map((b) => b.qid), ['w1', 'w2'], '보통 일 묶음에 검증이 안 끼고 둘은 묶임');
  reset();
});

test('방 시작 글 — 켜졌을 때 보통 일만 · 점검·배포·AI 테스트·묶음·명령·답 이어서는 뺌', async () => {
  reset(); const ok = await board.verifyStartNote(proj, { task: '고쳐 줘', title: '고치기' });
  assert.match(ok.note, /빌드 1번/); assert.match(ok.note, /\[검증함\]/); assert.equal(ok.head, git('rev-parse', 'HEAD'));
  for (const q of [{ task: '/개발완료', title: 'x' }, { task: 'a', gate: 'deploy' }, { task: 'a', autoTest: true }, { task: 'a', ref: 'verify:demo:1' }, { task: 'a', title: '🧪 묶음 검증' }, { task: 'a', title: '🔧 고치기' }, { task: 'a', title: '배포 준비' }, { task: 'a', resumeSessionId: 'x' }, { task: 'a', deployFix: true }])
    assert.equal((await board.verifyStartNote(proj, q)).note, '', JSON.stringify(q));
  reset(false); assert.equal((await board.verifyStartNote(proj, { task: 'a', title: 'b' })).note, '');
});

test('배포 누름 — 묶음 먼저 → 통과하면 이어서 · 검증 중 고친 것까지 다시 안 묻고 · 확인 안 한 도중 커밋은 다시 검증 · 통과 못 하면 멈춤', async () => {
  const press = async (rep, during) => {
    reset(); commit('src/d.js'); await tick([]);
    assert.equal(await board.verifyDeployStart(proj, { by: '__OWNER__' }), true);
    assert.equal(V().batch.why, 'deploy'); await openBatch('dddd0004');
    if (during) during();
    await tick([room('dddd0004', rep(git('rev-parse', 'HEAD')))]);
    const did = []; await board.verifyDeployStep(proj, 'demo', did);
    return { did, st: board.loadState() };
  };
  let x = await press((h) => '✅\n1 | 통과 | 됨\n검증 기준 커밋: ' + h);
  assert.deepEqual(x.did, ['demo:verify-continue']); assert.ok(x.st.queue.some((q) => q.gate === 'deploy' && q.runner));
  // 검증 중 커밋을 모두 확인했다고 적음 → 묻지 않고 이어서 (D35)
  let fix; x = await press((h) => '✅\n1 | 통과 | 됨\n검증 기준 커밋: ' + h + '\n도중 커밋 확인: ' + fix.slice(0, 9), () => { fix = commit('src/fix.js'); });
  assert.deepEqual(x.did, ['demo:verify-continue']); assert.ok(x.st.queue.some((q) => q.gate === 'deploy' && q.runner)); assert.equal(V().last.commits, 1); assert.equal(await blocked(), false);
  assert.ok(!Object.values(x.st.asks).some((a) => /한 번 눌러/.test(a.title)));
  // 다른 방 커밋이 끼었는데 안 적음(또는 줄이 없음) → 기준은 시작 커밋까지만 · 배포 안 나가고 새 검증이 따라감 · 사람에게 안 물음
  for (const line of [() => '\n도중 커밋 확인: ' + fix.slice(0, 9), () => '', () => '\n도중 커밋 확인: 없음', (o) => '\n도중 커밋 확인: ' + fix.slice(0, 9) + ' (다른 방 ' + o.slice(0, 9) + ' 는 확인 못 함)']) {
    let head0; x = await press((h) => '✅\n1 | 통과 | 됨\n검증 기준 커밋: ' + h + line(h), () => { head0 = git('rev-parse', 'HEAD'); fix = commit('src/fix.js'); commit('src/other.js'); });
    assert.equal(V().mark.commit, head0); assert.ok(V().last.unseen >= 1); assert.equal(await blocked(), true); assert.equal((await gate('button')).ok, false);
    assert.ok(!x.st.queue.some((q) => q.gate === 'deploy')); assert.equal(x.st.deployAuto.demo.verifyN, 2); assert.ok(V().batch && V().batch.why === 'deploy'); assert.equal(x.st.deployAuto.demo.pending.fixQid, V().batch.qid);
  }
  x = await press((h) => '✅\n1 | 문제 | 깨짐\n검증 기준 커밋: ' + h);
  assert.deepEqual(x.did, ['demo:verify-stop']); assert.ok(!x.st.queue.some((q) => q.gate === 'deploy'));
  reset(); commit('src/d.js'); await board.verifyDeployStart(proj, { by: '__OWNER__' });
  { const s = board.loadState(), a = s.asks[s.deployAuto.demo.pending.aid]; assert.equal(a.deployBook, 'on'); assert.equal(a.recommend, null); assert.match(a.question, /배포 그만두기/); s.asks = {}; board.saveState(s); }
  let did = []; await board.verifyDeployStep(proj, 'demo', did); assert.deepEqual(did, []);
  assert.equal(board.deployState(board.loadState(), [], 'demo', Date.now()).phase, 'booked', '솔루션 카드에 예약 표시');
  await openBatch('dddd0005'); await tick([room('dddd0005', '✅\n1 | 통과 | 됨\n검증 기준 커밋: ' + git('rev-parse', 'HEAD'))]);
  await board.verifyDeployStep(proj, 'demo', did); assert.deepEqual(did, ['demo:verify-continue']);
  // «배포 그만두기» — 배포만 취소(검증은 그대로) · 까닭을 맨 위에 한 번 · 되살아나지 않음
  reset(); commit('src/d2.js'); await board.verifyDeployStart(proj, { by: '__OWNER__' });
  { const s = board.loadState(); assert.equal(board.deployBookCancel(s, proj, '__OWNER__').kind, 'verify'); board.saveState(s); }
  did = []; await board.verifyDeployStep(proj, 'demo', did); assert.deepEqual(did, []); assert.ok(V().batch);
  assert.equal(await board.verifyDeployStart(proj, null), false); assert.equal(board.loadState().deployAuto.demo, undefined);
  { const c = Object.values(board.loadState().asks); assert.equal(c.length, 1); assert.equal(c[0].deployBook, 'off'); assert.match(c[0].question, /까닭: __OWNER__ 님이 «배포 그만두기»/); }
  { const x = board.deployState(board.loadState(), [], 'demo', Date.now()); assert.deepEqual([x.phase, x.closed], ['bookstop', true], '취소도 버튼에'); }
});

test('배포 버튼 상태 — 눌러 둔 예약을 단계마다 보여 줌 · 이어지지 못하면 까닭 · 다시 배포가 돌면 지워짐', async () => {
  const ds = (rooms, now) => board.deployState(board.loadState(), rooms || [], 'demo', now || Date.now());
  const edit = (fn) => { const s = board.loadState(); fn(s); board.saveState(s); };
  reset(); edit((s) => { s.deployRuns = {}; s.prodSeen = {}; s.parked = {}; });
  assert.equal(ds(), null, '누르기 전');
  commit('src/book.js'); await board.verifyDeployStart(proj, { by: '__OWNER__' });
  assert.deepEqual([ds().phase, ds().kind, ds().step], ['booked', 'verify', 'queue']);
  const old = room('00000001', '⏸ 답 필요', { name: '배포 준비', alive: true, status: { code: 'waiting' }, lastReportAt: Date.now() });
  assert.equal(ds([old]).phase, 'booked', '지난 준비 방보다 예약이 먼저');
  await openBatch('bbbb0001');
  const run = room('bbbb0001', '', { alive: true, turnOpen: true });
  assert.equal(ds([run]).step, 'run'); assert.equal(ds([run]).room, 'bbbb0001');
  assert.equal(ds([Object.assign({}, run, { turnOpen: false, status: { code: 'waiting' } })]).step, 'ask');
  edit((s) => { s.parked = { x: { id: 'bbbb0001' } }; }); assert.equal(ds([run]).step, 'parked');
  edit((s) => { s.parked = {}; delete s.verifySplit.demo.batch; }); assert.equal(ds().step, 'soon');
  edit((s) => { s.verifySplit.demo.rooms = { w: { state: 'work' } }; }); assert.equal(ds().step, 'work');
  edit((s) => { s.paused.demo = { at: new Date().toISOString() }; }); assert.equal(ds().step, 'paused');
  edit((s) => { s.paused = {}; s.verifySplit.demo.rooms = {}; s.verifySplit.demo.last = { qid: s.deployAuto.demo.pending.fixQid, raised: false, room: 'bbbb0001', problems: 1 }; });
  await board.verifyDeployStep(proj, 'demo', []);
  assert.equal(ds().phase, 'bookstop'); assert.match(ds().why, /통과 못 함/); assert.equal(ds().passed, false);
  assert.equal(ds([], Date.now() + 13 * 3600e3), null, '12시간 뒤 지움');
  edit((s) => { s.deployRuns = { demo: { result: 'ok', at: new Date(Date.now() + 1000).toISOString(), end: new Date(Date.now() + 2000).toISOString() } }; }); assert.equal(ds().phase, 'done');
  const passed = () => Object.values(board.loadState().asks).filter((a) => /묶음 검증 통과/.test(a.title));
  const card = { aid: 'askold', project: 'demo', byDoctor: true, title: 'Demo 묶음 검증 통과 — «배포» 한 번 눌러 이어서' };
  reset(); edit((s) => { s.deployRuns = {}; s.asks.askold = card; });
  await tick([]); assert.equal(passed().length, 1, '새 일이 없으면 그대로');
  commit('src/book3.js'); await tick([]); assert.equal(passed().length, 0, '검증 전 일이 생기면 빠짐');
  edit((s) => { s.asks.askold = card; });
  await board.verifyDeployStart(proj, { by: '__OWNER__' }); assert.equal(ds().phase, 'booked'); assert.equal(passed().length, 0, '다시 누르면 빠짐');
  // 막힘 고치기 예약
  reset(); edit((s) => { s.deployAuto.demo = { pressedAt: new Date().toISOString(), pending: { kind: 'unblock', fixQid: 'fx1' } }; s.queue = [{ qid: 'fx1', project: 'demo' }]; });
  assert.deepEqual([ds().kind, ds().step], ['unblock', 'queue']);
  edit((s) => { s.queue = []; s.qStarted.fx1 = { id: 'cccc0001', at: new Date().toISOString() }; });
  assert.equal(ds([room('cccc0001', '', { alive: true, turnOpen: true })]).step, 'run');
  reset();
});

test('설정 주소 — 주인만 · 켜면 지금 커밋이 기준 · 방 시작 자리에서 글과 장부가 붙음', async () => {
  reset(); { const s = board.loadState(); s.verifySplit = {}; board.saveState(s); }
  await new Promise((r) => board.server.listen(0, '127.0.0.1', r));
  const port = board.server.address().port;
  const req = (p, body, sock) => new Promise((ok, no) => { const pr = http.request({ host: '127.0.0.1', port, path: p, method: 'POST', agent: false, headers: { 'x-test-sock': sock, host: 'localhost:8800', origin: 'http://localhost:8800', 'content-type': 'application/json' } }, (r) => { let d = ''; r.on('data', (c) => d += c); r.on('end', () => ok({ code: r.statusCode, j: JSON.parse(d || '{}') })); }); pr.on('error', no); pr.end(JSON.stringify(body)); });
  try {
    assert.equal((await req('/api/verify-split', { project: 'demo', on: true }, 'agent')).code, 403);
    assert.equal(V(), undefined);
    const r = await req('/api/verify-split', { project: 'demo', on: true }, 'terminal'); assert.equal(r.code, 200, JSON.stringify(r.j));
    assert.equal(V().mark.commit, git('rev-parse', 'HEAD'));
    assert.equal((await req('/api/verify-now', { project: 'demo' }, 'terminal')).code, 409, '검증 전 없음');
    { const s = board.loadState(); s.queue.push({ qid: 'w1', project: 'demo', title: '새 일', task: '새 일 해 줘', createdAt: new Date().toISOString() }); board.saveState(s); }
    const go = await board.startQueuedNow(board.loadState().queue[0], proj); assert.ok(go.ok, go.err);
    const bg = fs.readFileSync(process.env.FAKE_BG_LOG, 'utf8').trim().split('\n').pop();
    assert.match(bg, /묶어서 따로/); assert.equal(V().rooms.deadbeef.state, 'work');
    const d = await board.buildBoard(); const pv = d.projects.find((p) => p.key === 'demo').verify; assert.equal(pv.on, true); assert.equal(pv.ready, true);
  } finally { board.server.close(); }
});

test('실행기 없는 솔루션의 정기 점검 — 검증 전이면 배포 단계만 빼고 묶음을 넣음 · 검증됐거나 꺼졌거나 실행기 있으면 그대로', async () => {
  const p2 = Object.assign({}, proj); delete p2.deploy;
  const item = () => { const s = board.loadState(); const q = { qid: 'chk1', project: 'demo', gate: 'check', steps: ['health', 'deploy'], task: 'x', createdAt: new Date().toISOString() }; s.queue = [q]; board.saveState(s); return q; };
  reset(); assert.equal(await board.verifyCheckDrop(p2, item()), null, '검증 전 없음');
  commit('src/a.js');
  assert.equal(await board.verifyCheckDrop(proj, item()), null, '실행기 있으면 runner.check 가 막음');
  const r = await board.verifyCheckDrop(p2, item());
  assert.deepEqual(r.steps, ['health']);
  const s = board.loadState();
  assert.deepEqual(s.queue.find((q) => q.qid === 'chk1').steps, ['health']);
  assert.ok(s.queue.some((q) => /^verify:demo:/.test(q.ref || '')), '묶음 검증이 들어감');
  assert.ok(Object.values(s.asks).some((a) => /검증 전/.test(a.title)));
  const s0 = board.loadState(); delete s0.verifySplit; board.saveState(s0);
  assert.equal(await board.verifyCheckDrop(p2, item()), null, '켠 적 없으면 그대로');
});

test('검증 방이 🕓 로 꺼진 채 멈춤 — 두 번 깨우고 · 그래도면 새 검증으로 바꾸고 배포 예약이 따라감 · 또 멈추면 끝', async () => {
  const M = 60e3, later = { code: 'later', wait: 'other', label: '덜 끝남 · 저절로 다시 시작해요' };
  const edit = (fn) => { const s = board.loadState(); fn(s); board.saveState(s); };
  const resumes = () => board.loadState().queue.filter((q) => q.resumeSessionId);
  const view = (rooms) => board.verifyView(board.loadState(), proj, rooms).batch;
  reset(); edit((s) => { s.deployRuns = {}; s.prodSeen = {}; s.handover = {}; s.laterResume = {}; });
  commit('src/st1.js'); await board.verifyDeployStart(proj, { by: '__OWNER__' });
  await openBatch('eeee1001'); const q1 = V().batch.qid;
  let r = room('eeee1001', '🕓 진행 중 — 화면 검사 기다림', { status: later });
  await tick([r]); assert.equal(resumes().length, 0, '방금 멈춘 방은 아직'); assert.equal(view([r]).state, 'stuck');
  assert.equal(board.deployState(board.loadState(), [r], 'demo', clock).step, 'stuck');
  await tick([r], clock + 6 * M); assert.equal(resumes().length, 1); assert.match(resumes()[0].task, /묶음 검증 방/);
  assert.equal(view([r]).state, 'resume'); assert.equal(V().batch.wakes.length, 1);
  await tick([r], clock + 90 * M); assert.equal(resumes().length, 1, '대기열에 있으면 또 넣지 않음');
  const s0 = board.loadState(); board.queueLaterRooms([r], s0, clock + 90 * M); assert.equal(s0.queue.filter((q) => q.resumeSessionId).length, 1);
  // 이어서 하는 중 → 또 🕓
  edit((s) => { s.queue = []; }); clock += 10 * M;
  await tick([Object.assign({}, r, { turnOpen: true })], clock + 60 * M); assert.equal(resumes().length, 0, '일하는 중이면 안 건드림');
  r = room('eeee1001', '🕓 진행 중 — 아직', { status: later });
  for (const st of [{ code: 'later', until: 20270101 }, { code: 'later', todoWait: [{}] }, { code: 'later', limit: {} }, { code: 'waiting' }]) { await tick([Object.assign({}, r, { status: st })], clock + 90 * M); assert.equal(resumes().length, 0, JSON.stringify(st)); }
  edit((s) => { s.paused = { demo: { at: 'x' } }; }); await tick([r], clock + 90 * M); assert.equal(resumes().length, 0, '일시정지 중엔 안 깨움'); edit((s) => { s.paused = {}; });
  await tick([r], clock + 6 * M); assert.equal(resumes().length, 1); assert.equal(V().batch.wakes.length, 2);
  // 세 번째 멈춤 → 새 검증
  edit((s) => { s.queue = []; }); clock += 10 * M; r = room('eeee1001', '🕓 진행 중 — 또', { status: later });
  await tick([r], clock + 6 * M);
  const q2 = V().batch.qid; assert.notEqual(q2, q1); assert.equal(V().last.fail, 'stuck'); assert.equal(V().batch.renew, q1);
  assert.equal(board.loadState().deployAuto.demo.pending.fixQid, q2, '눌러 둔 배포가 새 검증을 따라감');
  let did = []; await board.verifyDeployStep(proj, 'demo', did); assert.deepEqual(did, []);
  const s1 = board.loadState(); s1.laterResume = {}; board.queueLaterRooms([r], s1, clock + 9 * 3600e3); assert.equal(s1.queue.filter((q) => q.resumeSessionId).length, 0, '바뀐 옛 검증 방은 안 깨움');
  // 새 검증도 계속 멈추면 끝 — 배포 예약은 까닭과 함께 멈춤
  await openBatch('eeee1002');
  for (let i = 0; i < 3; i++) { edit((s) => { s.queue = []; }); clock += 10 * M; await tick([room('eeee1002', '🕓 진행 중 — ' + i, { status: later })], clock + 6 * M); }
  assert.equal(V().batch, undefined); await board.verifyDeployStep(proj, 'demo', did = []);
  assert.deepEqual(did, ['demo:verify-stop']); assert.match(board.deployState(board.loadState(), [], 'demo', Date.now()).why, /계속 멈춤/);
  reset();
});

test('답을 받아 차례만 기다리는 검증 방은 «멈춤» 이 아님 — 깨우기·재개는 그대로 멈춤 표시 · 깨우기·새 검증은 안 생김', async () => {
  const edit = (fn) => { const s = board.loadState(); fn(s); board.saveState(s); };
  reset(); edit((s) => { s.deployRuns = {}; s.prodSeen = {}; s.handover = {}; s.laterResume = {}; });
  commit('src/rp1.js'); await board.verifyDeployStart(proj, { by: '__OWNER__' }); await openBatch('eeee3001'); const q1 = V().batch.qid;
  const ask = room('eeee3001', '⏸ 답 필요 — 골라 주세요', { status: { code: 'waiting' } });
  const see = (r) => { const s = board.loadState(); return [board.verifyView(s, proj, [r]).batch.state, board.deployState(s, [r], 'demo', clock).step]; };
  const put1 = (o) => edit((s) => { s.queue = [Object.assign({ project: 'demo', title: 'x', task: '권고대로', resumeSessionId: 's-eeee3001', resumeCwd: dir, createdAt: new Date(clock).toISOString() }, o)]; });
  assert.deepEqual(see(ask), ['ask', 'ask']);
  const off = Object.assign({}, ask, { status: { code: 'off', label: '답 받음 · 순서 대기' }, pendingReply: { qid: 'replyx' } });   // 상황판이 답을 줄 세운 방에 붙이는 상태
  put1({ qid: 'replyx' });
  for (const r of [ask, off]) assert.deepEqual(see(r), ['reply', 'reply']);
  assert.equal(board.verifyView(board.loadState(), proj, [off]).batch.stopAt, undefined);
  await tick([off], clock + 90 * 60e3); assert.equal(board.loadState().queue.length, 1); assert.equal(V().batch.qid, q1); assert.ok(!(V().batch.wakes || []).length);
  put1({ qid: 'laterx', fromLater: true }); assert.deepEqual(see(off), ['resume', 'stuck']);
  put1({ qid: 'limitx', fromLimit: true }); assert.deepEqual(see(off), ['resume', 'stuck']);
  put1({ qid: 'replyy', task: board.RESUME_TEXT }); assert.deepEqual(see(off), ['resume', 'stuck'], '«재개» 는 답이 아님');
  put1({ qid: 'notex', note: true }); assert.deepEqual(see(off), ['note', 'note']);
  assert.equal(board.verifyRoomState(board.loadState(), off), 'reply', '깨우기·배포 조건이 읽는 상태는 그대로');
  await tick([off], clock + 90 * 60e3); assert.equal(board.loadState().queue.length, 1); assert.equal(V().batch.qid, q1); assert.ok(!(V().batch.wakes || []).length);
  // 일하는 중에 말이 줄 섬 — «검증» 줄도 배포 버튼도 «검증 중»(state 없음 = 화면 «묶음 검증 중»)
  const busy = Object.assign({}, off, { turnOpen: true, alive: true, status: { code: 'working' } });
  for (const qid of ['notex', 'replyx']) { put1({ qid, note: qid === 'notex' || undefined }); assert.deepEqual(see(busy), [undefined, 'run'], qid); }
  const h = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.match(h, /bs === 'reply' \? K\('🧪 답 받음/); assert.match(h, /\n +reply: K\('🧪 답 받음/);
  assert.match(h, /bs === 'note' \? K\('🧪 보낸 말/); assert.match(h, /\n +note: K\('🧪 보낸 말/);
  reset();
});

test('검증 방 — 이어 하다 끝나면 정상 통과 · 새 방으로 넘어가면 그 방을 따라감 · 사람이 멈춘 🕓 방은 한 시간 뒤 끝', async () => {
  const later = { code: 'later', wait: 'other', label: 'x' }, edit = (fn) => { const s = board.loadState(); fn(s); board.saveState(s); };
  const pass = () => '✅\n1 | 통과 | 됨\n검증 기준 커밋: ' + git('rev-parse', 'HEAD');
  const open = async (id, f) => { reset(); edit((s) => { s.handover = {}; s.userStopped = {}; s.laterResume = {}; }); commit(f); edit((s) => board.verifyQueue(s, proj, 'hand')); await openBatch(id); };
  await open('eeee2001', 'src/sa.js'); let r = room('eeee2001', '🕓 진행 중 — 검사', { status: later });
  await tick([r], clock + 6 * 60e3); edit((s) => { s.queue = []; }); clock += 10 * 60e3;
  await tick([room('eeee2001', pass())]); assert.equal(V().last.raised, true); assert.equal(await blocked(), false);
  await open('eeee2002', 'src/sb.js'); r = room('eeee2002', '🕓 진행 중 — 검사', { status: later });
  edit((s) => { s.handover = { 's-eeee2002': { id: 'eeee2002', newId: 'eeee2003' } }; });
  await tick([r, room('eeee2003', pass())]); assert.equal(V().last.room, 'eeee2003'); assert.equal(V().last.raised, true);
  await open('eeee2004', 'src/sc.js'); r = room('eeee2004', '🕓 진행 중 — 검사', { status: later });
  edit((s) => { s.userStopped = { 's-eeee2004': new Date().toISOString() }; });
  await tick([r], clock + 10 * 60e3); assert.ok(V().batch); assert.equal(board.loadState().queue.length, 0, '사람이 멈춘 방은 안 깨움');
  await tick([r], clock + VSP.STALL_MS + 60e3); assert.equal(V().batch, undefined); assert.equal(V().last.raised, false);
  edit((s) => { s.userStopped = {}; }); reset();
});

test('눌러 둔 배포가 먼저 — 대기열에 선 방은 안 기다림 · 검증 전 커밋을 만드는 방만 기다림 · 새 일은 멈춤 (2026-12-28)', async () => {
  const M = 60e3, edit = (fn) => { const s = board.loadState(); fn(s); board.saveState(s); };
  const pass = () => '✅\n1 | 통과 | 됨\n검증 기준 커밋: ' + git('rev-parse', 'HEAD');
  const hold = (rooms) => board.bookHold(board.loadState(), rooms || [], 'demo', Date.now());
  // 답이 대기열에 선 방(⏸ 뒤 답 받음) — 예전 장부에 «일하는 중» 으로 남아 있어도 2분 뒤 빠지고, 다시 안 들어감
  reset(); edit((s) => { s.deployRuns = {}; s.prodSeen = {}; }); begin('abcd0001');
  const w = room('abcd0001', '⏸ 답 필요', { pendingReply: { qid: 'r1' } });
  edit((s) => { Object.assign(s.verifySplit.demo.rooms.abcd0001, { seenAt: w.lastReportAt, at: new Date(clock - 20 * M).toISOString() }); });
  commit('src/bk1.js'); await tick([w]); assert.equal(V().rooms.abcd0001.state, 'work'); await tick([w], clock + 3 * M);
  assert.equal(V().rooms.abcd0001.state, 'none'); assert.equal(await blocked(), true, '그 사이 커밋은 여전히 검증 전');
  await tick([w], clock + 6 * M); assert.equal(V().rooms.abcd0001.state, 'none', '대기열에 답이 있을 뿐이면 일하는 중 아님');
  // 배포 누름 → 검증 방·우선 실행·gate 만 통과
  await board.verifyDeployStart(proj, { by: '__OWNER__' }); const qid = V().batch.qid;
  let h = hold(); assert.ok(h);
  for (const [q, ok] of [[{ qid: 'n1' }, false], [{ qid: 'r1', resumeSessionId: w.sessionId }, false], [{ qid }, true], [{ qid: 'p', priority: true }, true], [{ qid: 'g', gate: 'deploy' }, true], [{ qid: 'f', deployFix: true }, true]]) assert.equal(board.bookPass(h, q), ok, JSON.stringify(q));
  await openBatch('abcd0002');
  const vr = (o) => room('abcd0002', '', Object.assign({ alive: true, turnOpen: true }, o));
  h = hold([vr()]); assert.equal(board.bookPass(h, { qid: 'x', resumeSessionId: 's-abcd0002' }), true, '검증 방 이어서 하기는 통과'); assert.equal(board.bookPass(h, { qid: 'n1' }), false);
  assert.equal(hold([vr({ turnOpen: false, status: { code: 'waiting' } })]), null, '검증 방이 답을 기다리면 다른 일을 안 막음');
  assert.equal(hold([vr({ turnOpen: false, lastReport: '🕓 나중에', status: { code: 'later', limit: {} } })]), null, '한도로 멈췄으면 안 막음');
  // 검증 통과 뒤 다른 방이 일하는 중 — 검증 전 커밋이 없으면 그 방을 안 기다리고 배포
  begin('abcd0003'); const busy = room('abcd0003', '', { alive: true, turnOpen: true, lastReportAt: 0 });
  await tick([w, busy, room('abcd0002', pass())]); assert.equal(V().last.raised, true); assert.equal(V().rooms.abcd0003.state, 'work');
  assert.equal(board.deployState(board.loadState(), [busy], 'demo', Date.now()).step, 'soon');
  let did = []; await board.verifyDeployStep(proj, 'demo', did); assert.deepEqual(did, ['demo:verify-continue']);
  assert.equal(hold([busy]), null, '배포가 시작되면 일시정지가 대신 막음');
  // 끈 솔루션에서도 도중 커밋을 안 적으면 안 나가고 새 검증 (Fable 완료 검증 ①)
  reset(); commit('src/off1.js'); edit((s) => { Object.assign(s.verifySplit.demo, { on: false, until: git('rev-parse', 'HEAD') }); });
  await board.verifyDeployStart(proj, { by: '__OWNER__' }); await openBatch('abcd0007'); commit('src/off2.js');
  await tick([room('abcd0007', pass())]); assert.equal(V().last.unseen, 1); assert.equal(await blocked(), true); assert.equal((await gate('button')).ok, false);
  await board.verifyDeployStep(proj, 'demo', did = []); assert.deepEqual(did, []); assert.ok(V().batch, '새 검증');
  // 막힘 고치는 방 — 일하는 동안 막고, 🕓 로 쉬면 풂 · 끈 솔루션에서 못 보고 지나간 차례의 커밋도 셈
  reset(); edit((s) => { s.deployAuto.demo = { pressedAt: new Date().toISOString(), pending: { kind: 'unblock', fixQid: 'fx9' } }; s.qStarted.fx9 = { id: 'abcd0009', at: new Date().toISOString() }; });
  assert.ok(hold([room('abcd0009', '', { alive: true, turnOpen: true })])); assert.equal(hold([room('abcd0009', '🕓 나중에 — 할 일', { alive: true, status: { code: 'later' } })]), null);
  reset(); begin('abcd0010'); await tick([room('abcd0010', '⏸ 답 필요')]); edit((s) => { Object.assign(s.verifySplit.demo, { on: false, until: git('rev-parse', 'HEAD') }); });
  commit('src/bk9.js'); await tick([room('abcd0010', '✅ 완료')]); assert.equal(await blocked(), true, '못 본 차례');
  // 일하는 방이 새 커밋을 만듦 → 그 차례만 기다림 (끈 솔루션도)
  for (const on of [true, false]) {
    reset(); commit('src/bk2.js'); await board.verifyDeployStart(proj, { by: '__OWNER__' }); await openBatch('abcd0004'); begin('abcd0005');
    const b5 = room('abcd0005', '', { alive: true, turnOpen: true, lastReportAt: 0 });
    if (!on) edit((s) => { Object.assign(s.verifySplit.demo, { on: false, until: git('rev-parse', 'HEAD') }); });
    await tick([b5, room('abcd0004', pass())]); assert.equal(V().last.raised, true); commit('src/bk3.js'); await tick([b5]);
    assert.equal(await blocked(), true, 'on=' + on);
    const d = board.deployState(board.loadState(), [b5], 'demo', Date.now()); assert.deepEqual([d.step, d.n, d.names[0]], ['work', 1, '일 abcd0005']);
    await board.verifyDeployStep(proj, 'demo', did = []); assert.deepEqual(did, []); assert.equal(V().batch, undefined, '일하는 중엔 묶음도 안 넣음');
    await tick([room('abcd0005', '✅ 완료')]); await board.verifyDeployStep(proj, 'demo', did = []); assert.deepEqual(did, []); assert.ok(V().batch, '끝나면 새 검증');
  }
  // 끈 솔루션 — 기록이 다 비어도 눌러 둔 배포가 결과를 읽기 전엔 안 지움
  reset(); commit('src/bk4.js'); await board.verifyDeployStart(proj, { by: '__OWNER__' }); await openBatch('abcd0006'); const bk5 = commit('src/bk5.js');
  edit((s) => { Object.assign(s.verifySplit.demo, { on: false, until: git('rev-parse', 'HEAD') }); });
  const p6 = room('abcd0006', pass() + '\n도중 커밋 확인: ' + bk5); await tick([p6]); await tick([p6]); assert.ok(V(), '안 지움');
  await board.verifyDeployStep(proj, 'demo', did = []); assert.deepEqual(did, ['demo:verify-continue']);
  await tick([p6]); assert.equal(V(), undefined, '읽은 뒤엔 지움');
  reset();
});
