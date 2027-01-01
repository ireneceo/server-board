// 배포 따라가기 — 버튼 누른 뒤 막음·준비 방 막힘을 고치는 방에 넘기고 이어서 배포
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { loadBoard } = require('./sandbox');

const { board, sb } = loadBoard();
test.after(() => sb.cleanup());
// 예약된 대기열 확인은 돌리지 않는다 — 다음 경우가 넣은 일을 정상으로 시작해 버려 바쁠 때 가끔 깨졌음(verify-split.test.js 와 같은 까닭 · 여기서는 단계를 직접 부름)
{ const st = global.setTimeout; global.setTimeout = (fn, ms, ...a) => (fn && (fn.name === 'queueTick' || /queueTick\(\)/.test(String(fn))) ? { unref() {}, ref() {} } : st(fn, ms, ...a)); }
const runner = board.runner;
fs.mkdirSync(path.join(sb.home, 'dev-server', 'board'), { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'depfollow-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const dir = path.join(tmp, 'demo');
fs.mkdirSync(dir, { recursive: true });
const git = (...a) => execFileSync('git', ['-C', dir].concat(a), { encoding: 'utf8' }).trim();
git('init', '-q'); git('config', 'user.email', 't@t'); git('config', 'user.name', 't');
fs.writeFileSync(path.join(dir, 'deploy.sh'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
fs.writeFileSync(path.join(dir, 'app.js'), 'v1\n');
git('add', '-A'); git('commit', '-qm', 'one');
const proj = { key: 'demo', name: 'Demo', dir, deploy: { command: './deploy.sh --auto', prep: true } };
const prep = (report, id) => ({ id: id || 'prep0001', sessionId: 's' + (id || 'prep0001'), name: '배포 준비', project: 'demo', lastReport: report });

function reset(ch, holds) {
  const st = board.loadState();
  st.deployAuto = ch === null ? {} : { demo: Object.assign({ pressedAt: new Date().toISOString(), by: '__OWNER__', n: 0 }, ch || {}) };
  st.deployHold = { demo: {} };
  for (const h of holds || []) st.deployHold.demo[h.hid] = Object.assign({ at: new Date().toISOString() }, h);
  st.queue = []; st.asks = {}; st.qStarted = {}; st.paused = {};
  board.saveState(st);
}
const HOLD_OLD = { hid: 'rf7421692', room: 'f7421692', roomName: '배포 준비', reason: '나갈 코드 없음' };
const HOLD_FABLE = { hid: 'r12cf1568', room: '12cf1568', roomName: '청구서', reason: 'Fable 조건 — 운영 청구서 읽기 대조' };
const HOLD_OWNER = { hid: 'hmxowner', room: null, reason: '주인이 막음' };

test('준비 방 지시문 — 누를 때 막음 목록·«풀림 <hid>: 근거» · «나갈 코드 없음» 은 막지 않음 · 고칠 일은 방이 안 넣음', () => {
  const t0 = board.deployPrepText(proj);
  assert.doesNotMatch(t0, /누를 때 있던 배포 막음/);
  assert.match(t0, /나갈 코드 없음/);
  assert.match(t0, /이 방이 대기열에 넣지 않는다/);
  const t1 = board.deployPrepText(proj, [HOLD_OLD]);
  assert.match(t1, /rf7421692 — «나갈 코드 없음»/);
  assert.match(t1, /풀림 <hid>: <근거/);
});

test('준비 방 ✅ — 근거 줄이 있는 «누를 때 막음» 만 풂 · 주인 막음·자기 막음·목록 밖은 안 풂', () => {
  reset({ holdsAtPress: [HOLD_OLD, HOLD_FABLE] }, [HOLD_OLD, HOLD_FABLE, HOLD_OWNER, { hid: 'rprep0001', room: 'prep0001', reason: '새 막음' }]);
  const rep = '✅ 배포 준비 끝\n풀림 rf7421692: 지난 배포 뒤 앱 커밋 3개 — 나갈 코드 있음\n풀림 hmxowner: 괜찮음\n풀림 rprep0001: 자기 것\n풀림 r12cf1568:\n';
  const r = board.deployFollowPre(proj, 'button', { prepOk: true, room: prep(rep) });
  assert.equal(r, null);
  const left = Object.keys(board.loadState().deployHold.demo).sort();
  assert.deepEqual(left, ['hmxowner', 'r12cf1568', 'rprep0001'], '근거 없는 줄·주인·자기 막음은 남음');
  assert.equal(board.loadState().deployAuto.demo.holdsAtPress, undefined);
});

test('준비 방 ⏸(✅ 아님)면 막음을 풀지 않음 · 버튼 묶음이 아니면 아무것도 안 함', () => {
  reset({ holdsAtPress: [HOLD_OLD] }, [HOLD_OLD]);
  board.deployFollowPre(proj, 'button', { prepOk: false, room: prep('⏸ 막음\n풀림 rf7421692: 확인함') });
  assert.ok(board.loadState().deployHold.demo.rf7421692);
  board.deployFollowPre(proj, 'schedule', { prepOk: true, room: prep('✅\n풀림 rf7421692: 확인함') });
  assert.ok(board.loadState().deployHold.demo.rf7421692);
});

test('«나갈 코드 없음» — 실행 안 하고 묶음만 닫음 · 막음은 그대로', () => {
  reset({}, [HOLD_OWNER]);
  const r = board.deployFollowPre(proj, 'button', { prepOk: true, room: prep('✅ 배포 준비 끝 — 나갈 코드 없음') });
  assert.equal(r.nothing, true);
  const st = board.loadState();
  assert.equal(st.deployAuto.demo, undefined);
  assert.ok(st.deployHold.demo.hmxowner);
  assert.ok(Object.values(st.asks).some((a) => /나갈 코드 없음 — 배포 안 함/.test(a.title)));
});

test('막힘 넘기기 — 방 막음·준비 방만이면 대기열 맨 앞 고칠 일 + 카드 · 주인 막음·다른 막힘·6시간·3번이면 안 넘김', async () => {
  const bad = [{ code: 'hold', ok: false, text: '막음 표식: «Fable 조건»' }, { code: 'prep', ok: false, text: '준비 방 ✅ 아님' }];
  reset({}, [HOLD_FABLE]);
  const st0 = board.loadState(); st0.queue = [{ qid: 'qa', project: 'demo', title: '다른 일', task: 'x' }]; board.saveState(st0);
  assert.equal(board.deployUnblockQueue(proj, bad, { room: prep('⏸ 막음 — 운영 청구서 대조 남음') }), true);
  await new Promise((s) => setTimeout(s, 300));   // HEAD 저장
  let st = board.loadState();
  assert.equal(st.queue[0].title, '배포 막힘 풀기');
  assert.ok(st.queue[0].deployUnblock);
  assert.match(st.queue[0].task, /배포 막음은 이 방이 풀지 않는다/);
  assert.match(st.queue[0].task, /운영 청구서 대조 남음/);
  const pd = st.deployAuto.demo.pending;
  assert.equal(pd.kind, 'unblock'); assert.equal(pd.commit, git('rev-parse', 'HEAD')); assert.ok(pd.scriptsHash);
  assert.ok(st.asks[pd.aid] && /고치는 방이 맡음 \(1\/3\)/.test(st.asks[pd.aid].title));
  // 방 명령으로 같은 고칠 일을 심을 수 없음 — 서버 거절 정규식과 같은 머리
  assert.match(st.queue[0].task, /^\[상황판 배포 따라가기/);
  // 안 넘기는 경우
  reset({}, [HOLD_OWNER]);
  assert.equal(board.deployUnblockQueue(proj, bad, {}), false);
  reset({}, [HOLD_FABLE]);
  assert.equal(board.deployUnblockQueue(proj, bad.concat([{ code: 'approved', ok: false, text: '승인 안 됨' }]), {}), false);
  reset({ pressedAt: new Date(Date.now() - 7 * 3600 * 1000).toISOString() }, [HOLD_FABLE]);
  assert.equal(board.deployUnblockQueue(proj, bad, {}), false);
  reset({ unblockN: 3 }, [HOLD_FABLE]);
  assert.equal(board.deployUnblockQueue(proj, bad, {}), false);
  reset(null, [HOLD_FABLE]);
  assert.equal(board.deployUnblockQueue(proj, bad, {}), false, '버튼 묶음 없음');
});

async function queued() {
  reset({}, [HOLD_FABLE]);
  board.deployUnblockQueue(proj, [{ code: 'hold', ok: false, text: 'x' }], { room: prep('⏸ 막음') });
  await new Promise((s) => setTimeout(s, 300));
  return board.loadState().deployAuto.demo.pending;
}
const fixRoom = (report, extra) => Object.assign({ id: 'fix00001', sessionId: 'sfix', project: 'demo', name: '배포 막힘 풀기', alive: false, turnOpen: false, status: { code: 'stopped' },
  lastReport: report, lastReportAt: Date.now() - 4 * 60000, lastActivity: Date.now() - 4 * 60000 }, extra || {});
function started(pd) { const st = board.loadState(); st.queue = st.queue.filter((q) => q.qid !== pd.fixQid); st.qStarted[pd.fixQid] = { id: 'fix00001', at: new Date().toISOString() }; st.deployAuto.demo.pending.at = new Date(Date.now() - 10 * 60000).toISOString(); board.saveState(st); }

test('따라가기 틱 — 시작 전·일하는 중은 기다림 · ✅ 아님이면 카드 · 카드가 빠져도 이어 감 · «배포 그만두기» 만 취소(시작 전 고칠 일 뺌)', async () => {
  let pd = await queued();
  let did = [];
  await board.deployUnblockStep(proj, 'demo', { rooms: [] }, did);
  assert.deepEqual(did, []);
  started(pd);
  await board.deployUnblockStep(proj, 'demo', { rooms: [fixRoom('✅', { alive: true, turnOpen: true })] }, did);
  assert.deepEqual(did, []);
  // 보고가 막힌 시각보다 앞이면 아직
  const st1 = board.loadState(); st1.deployAuto.demo.pending.at = new Date().toISOString(); board.saveState(st1);
  await board.deployUnblockStep(proj, 'demo', { rooms: [fixRoom('✅ 고침')] }, did);
  assert.deepEqual(did, []);
  pd = await queued(); started(pd);
  await board.deployUnblockStep(proj, 'demo', { rooms: [fixRoom('🕓 진행 중 — 전체 검사가 끝나길 기다림')] }, did);
  assert.deepEqual(did, []);
  assert.equal(board.loadState().deployAuto.demo.pending.fixQid, pd.fixQid);
  await board.deployUnblockStep(proj, 'demo', { rooms: [fixRoom('❌ 못 고침')] }, did);
  assert.deepEqual(did, ['demo:follow-notok']);
  assert.ok(Object.values(board.loadState().asks).some((a) => /이어서 배포 안 함/.test(a.title)));
  assert.equal(Object.values(board.loadState().asks).find((a) => /이어서 배포 안 함/.test(a.title)).deployBook, 'note', '답하기가 아니라 «✓ 확인함» 만');
  // 카드가 빠짐(확인·답하기·모두 처리) — 취소 아님 · «배포 그만두기» 만 취소
  pd = await queued();
  const st = board.loadState(); delete st.asks[pd.aid]; board.saveState(st);
  did = [];
  await board.deployUnblockStep(proj, 'demo', { rooms: [] }, did);
  assert.deepEqual(did, []);
  assert.equal(board.loadState().deployAuto.demo.pending.fixQid, pd.fixQid);
  const s2 = board.loadState(); assert.equal(board.deployCancelable(s2, 'demo'), 'unblock');
  assert.equal(board.deployBookCancel(s2, proj, '__OWNER__').ok, true); board.saveState(s2);
  assert.equal(board.loadState().deployAuto.demo, undefined);
  assert.equal(board.loadState().queue.some((q) => q.deployUnblock), false);
});

test('따라가기 틱 — 고친 방 ✅ + 새 커밋이면 «배포 한 번» 카드 · 커밋 없으면 같은 묶음으로 이어서(준비 방 강제 · 막음 다시 확인)', async () => {
  let pd = await queued(); started(pd);
  fs.writeFileSync(path.join(dir, 'app.js'), 'v2\n'); git('commit', '-qam', 'fix');
  let did = [];
  await board.deployUnblockStep(proj, 'demo', { rooms: [fixRoom('✅ 고침')] }, did);
  assert.deepEqual(did, ['demo:follow-commits']);
  let st = board.loadState();
  assert.ok(Object.values(st.asks).some((a) => /막힘 고쳐짐 — «배포» 한 번/.test(a.title) && /fix/.test(a.question)));
  assert.match(board.deployBookStop(st, 'demo', Date.now()).why, /새 커밋이 생겨/, '버튼에 까닭 — 12-30 07:47 은 빈 값이었음');
  assert.equal(st.deployAuto.demo.pending, undefined);
  // 커밋 없음 → 이어서
  pd = await queued(); started(pd);
  did = [];
  const pj = path.join(sb.home, 'dev-server', 'projects.json');
  const pjs = JSON.parse(fs.readFileSync(pj, 'utf8')); const arr = pjs.projects || pjs;
  const i = arr.findIndex((x) => x.key === 'demo'); if (i >= 0) arr[i] = proj; else arr.push(proj);
  fs.writeFileSync(pj, JSON.stringify(pjs));
  await board.deployUnblockStep(proj, 'demo', { rooms: [fixRoom('✅ 개발 DB 시험 데이터 고침(커밋 없음)')] }, did);
  assert.deepEqual(did, ['demo:follow-start']);
  st = board.loadState();
  const ch = st.deployAuto.demo;
  assert.equal(ch.pending, undefined);
  assert.equal(ch.unblockN, 1, '묶음 유지(새로 안 만듦)');
  assert.deepEqual(ch.holdsAtPress.map((h) => h.hid), ['r12cf1568'], '남은 막음은 새 준비 방이 다시 확인');
  assert.ok(st.asks[ch.followAid] && /막힘 풀림 — 이어서 배포 준비 중/.test(st.asks[ch.followAid].title));
  const gate = st.queue.find((q) => q.project === 'demo' && q.gate === 'deploy');
  assert.ok(gate && gate.runner && gate.forcePrep && !gate.autoRetry, '버튼과 같은 길 · 준비 방 강제');
  // 이어서 카드가 빠져도 그대로 · «배포 그만두기» 면 실행 직전 그만둠
  delete st.asks[ch.followAid]; board.saveState(st);
  assert.equal(board.deployFollowPre(proj, 'button', { prepOk: false, room: prep('⏸') }), null);
  st = board.loadState(); assert.equal(board.deployBookCancel(st, proj, '__OWNER__').kind, 'follow'); board.saveState(st);
  assert.ok(!st.queue.some((q) => q.gate === 'deploy')); assert.equal(board.deployCancelable(st, 'demo'), null, '두 번 안 됨');
  const r = board.deployFollowPre(proj, 'button', { prepOk: true, room: prep('✅ 배포 준비 끝') });
  assert.equal(r.cancelled, true);
  assert.equal(board.loadState().deployAuto.demo, undefined);
});

test('배포 스크립트가 막힌 뒤 바뀌면 이어서 안 함', async () => {
  const pd = await queued(); started(pd);
  fs.appendFileSync(path.join(dir, 'deploy.sh'), '# x\n');
  const did = [];
  await board.deployUnblockStep(proj, 'demo', { rooms: [fixRoom('✅ 고침')] }, did);
  assert.deepEqual(did, ['demo:follow-scripts']);
  git('checkout', '--', 'deploy.sh');
});

test('«배포» 버튼 — 방 막음뿐이면 거절 않고 묶음 시작(준비 방 강제·누를 때 막음 저장) · 주인 막음은 409 · 막힘 고치는 중이면 409', async () => {
  const http = require('http');
  const pf = path.join(sb.home, 'dev-server', 'projects.json'); const pj0 = fs.readFileSync(pf, 'utf8');
  const arr = JSON.parse(pj0); const list = arr.projects || arr;
  const i = list.findIndex((x) => x.key === 'demo'); const p2 = Object.assign({}, proj, { prodLabel: '운영' }); if (i >= 0) list[i] = p2; else list.push(p2);
  fs.writeFileSync(pf, JSON.stringify(arr));
  const origCheck = runner.check;
  runner.check = async (pp) => { const hs = Object.values((board.loadState().deployHold || {}).demo || {}); return [{ code: 'approved', ok: true, text: 'ok' }, { code: 'hold', ok: !hs.length, text: '막음 ' + hs.length }]; };
  await new Promise((r) => board.server.listen(0, '127.0.0.1', r));
  const port = board.server.address().port;
  const press = () => new Promise((ok, no) => {
    const r = http.request({ host: '127.0.0.1', port, path: '/api/projects/demo/deploy', method: 'POST', agent: false, headers: { 'x-test-sock': 'terminal', host: 'localhost:8800', origin: 'http://localhost:8800', 'content-type': 'application/json' } }, (res) => { let d = ''; res.on('data', (c) => (d += c)); res.on('end', () => { let j = {}; try { j = JSON.parse(d); } catch (_) {} ok([res.statusCode, j]); }); });
    r.on('error', no); r.end(JSON.stringify({ typed: 'demo' }));
  });
  try {
    reset(null, [HOLD_OLD]);
    let [code, j] = await press();
    assert.equal(code, 200, JSON.stringify(j));
    assert.match(j.message, /막음 1개/);
    let st = board.loadState();
    assert.deepEqual(st.deployAuto.demo.holdsAtPress.map((h) => h.hid), ['rf7421692']);
    assert.ok(st.deployHold.demo.rf7421692, '누를 때는 풀지 않음 — 준비 방이 근거를 대야 풂');
    const g = st.queue.find((q) => q.gate === 'deploy') || {};
    const started = Object.keys(st.paused).includes('demo');
    assert.ok(g.forcePrep || started, JSON.stringify(st.queue));
    // 주인 막음 섞임
    reset(null, [HOLD_OLD, HOLD_OWNER]);
    [code, j] = await press();
    assert.equal(code, 409); assert.equal(j.code, 'RUNNER_BLOCKED');
    // 막힘 고치는 중
    reset({ pending: { kind: 'unblock', fixQid: 'qz', at: new Date().toISOString() } }, [HOLD_FABLE]);
    [code, j] = await press();
    assert.equal(code, 409); assert.equal(j.code, 'UNBLOCK_RUNNING');
    assert.equal(board.loadState().deployAuto.demo.pending.fixQid, 'qz', '묶음을 새로 만들지 않음');
  } finally { runner.check = origCheck; board.server.close(); fs.writeFileSync(pf, pj0); reset(null, []); }
});

test('runnerGo — 준비 방이 막고 끝나면 «조건 막힘» 카드 대신 고치는 방에 넘김 · 다른 막힘이면 지금처럼 카드', async () => {
  const origCheck = runner.check;
  try {
    runner.check = async () => [{ code: 'hold', ok: false, text: '막음' }, { code: 'prep', ok: false, text: '준비 방 ✅ 아님' }];
    reset({}, [HOLD_FABLE]);
    let r = await board.runnerGo(proj, 'button', { prepOk: false, room: prep('⏸ 막음 — 대조 남음'), by: '__OWNER__' });
    assert.equal(r.unblock, true);
    let st = board.loadState();
    assert.ok(st.queue.some((q) => q.deployUnblock));
    assert.ok(!Object.values(st.asks).some((a) => /조건 \d개 막힘/.test(a.title)));
    runner.check = async () => [{ code: 'approved', ok: false, text: '승인 안 됨' }];
    reset({}, []);
    r = await board.runnerGo(proj, 'button', { prepOk: true, room: prep('✅ 배포 준비 끝'), by: '__OWNER__' });
    assert.equal(r.ok, false); assert.equal(r.unblock, undefined);
    st = board.loadState();
    assert.ok(Object.values(st.asks).some((a) => /조건 1개 막힘/.test(a.title)));
  } finally { runner.check = origCheck; }
});

test('완료 검증 고침 — 두 번 넘겨도 고칠 일 하나 · 그만두면 시작 전 고칠 일 뺌 · 따라가기 밖 막힘이면 «이어서» 카드 지움 · 굵게 쓴 «풀림» 도 읽음', async () => {
  const bad = [{ code: 'hold', ok: false, text: 'x' }];
  const pd = await queued();
  assert.equal(board.deployUnblockQueue(proj, bad, {}), true);
  let st = board.loadState();
  assert.equal(st.queue.filter((q) => q.deployUnblock).length, 1);
  assert.equal(st.deployAuto.demo.pending.fixQid, pd.fixQid);
  // 6시간 넘어 그만둠 → 시작 전 고칠 일 빠짐
  st.deployAuto.demo.pressedAt = new Date(Date.now() - 7 * 3600 * 1000).toISOString(); board.saveState(st);
  const did = [];
  await board.deployUnblockStep(proj, 'demo', { rooms: [] }, did);
  assert.deepEqual(did, ['demo:follow-window']);
  assert.equal(board.loadState().queue.some((q) => q.deployUnblock), false);
  // «이어서» 카드가 있는데 다른 조건으로 막힘 → 카드 지움
  reset({ unblockN: 3, followAid: 'askfollow' }, [HOLD_FABLE]);
  st = board.loadState(); st.asks.askfollow = { aid: 'askfollow', project: 'demo', title: 'Demo 막힘 풀림 — 이어서 배포 준비 중', byDoctor: true }; board.saveState(st);
  const origCheck = runner.check;
  try {
    runner.check = async () => [{ code: 'hold', ok: false, text: '막음' }];
    await board.runnerGo(proj, 'button', { prepOk: true, room: prep('⏸ 막음'), by: '__OWNER__' });
  } finally { runner.check = origCheck; }
  st = board.loadState();
  assert.equal(st.asks.askfollow, undefined);
  assert.equal(st.deployAuto.demo.followAid, undefined);
  // 굵게
  reset({ holdsAtPress: [HOLD_OLD] }, [HOLD_OLD]);
  board.deployFollowPre(proj, 'button', { prepOk: true, room: prep('✅ 배포 준비 끝\n- **풀림 rf7421692**: 앱 커밋 3개 있음') });
  assert.equal(board.loadState().deployHold.demo.rf7421692, undefined);
});

test('실패 까닭 줄 — git «fatal: not a git repository» 는 원인 아님 · 마지막 [ERROR] 줄', () => {
  const t = 'fatal: not a git repository (or any of the parent directories): .git\n[ERROR] 앞 경고\n✓ ok\n\x1b[0;31m[ERROR]\x1b[0m 실브라우저 mount 실패 — 크래시 감지. 수정 후 재배포.\n';
  const c = runner.failCause(t);
  assert.match(c.title, /^실브라우저 mount 실패/);
});

test('배포 명령이 이미 돌면 그만두기 안 됨 · 조건 보는 사이 누르면 배포 명령을 안 누름 · 옛 «닫으면 취소» 카드는 글이 바뀜', async () => {
  reset({ followAid: 'askold1' });
  let st = board.loadState(); st.queue = [{ qid: 'g1', project: 'demo', gate: 'deploy', runner: true }]; st.deployRuns = { demo: { result: 'running', at: new Date().toISOString() } };
  assert.equal(board.deployCancelable(st, 'demo'), null); assert.equal(board.deployBookCancel(st, proj, '__OWNER__').ok, false);
  st.deployRuns = {}; st.asks.askold1 = { aid: 'askold1', project: 'demo', title: 't', question: '본문이에요.\n고치는 중 **그만두려면 이 카드를 닫아 주세요.**', recommend: '할 것 없음', createdAt: new Date().toISOString() };
  board.saveState(st); board.deployBookMigrate(); st = board.loadState();
  assert.equal(st.asks.askold1.deployBook, 'on'); assert.equal(st.asks.askold1.recommend, null);
  assert.doesNotMatch(st.asks.askold1.question, /닫아 주세요/); assert.match(st.asks.askold1.question, /본문이에요[^]*배포 그만두기/);
  const oc = runner.check, os0 = runner.start; let started0 = 0;
  runner.start = async () => { started0++; return { ok: true, runId: 'x' }; };
  runner.check = async () => { const s = board.loadState(); board.deployBookCancel(s, proj, '__OWNER__'); board.saveState(s); return [{ code: 'approved', ok: true, text: 'ok' }]; };
  st.queue = []; st.paused = { demo: { gate: 'deploy', runnerPending: true } }; board.saveState(st);
  try { const r = await board.runnerGo(proj, 'button', { prepOk: true, by: '__OWNER__', room: prep('✅ 배포 준비 끝') }); assert.equal(r.cancelled, true); assert.equal(started0, 0); }
  finally { runner.check = oc; runner.start = os0; }
});

test('지난 «이어서» 표시만 남으면 그만두기 없음 · 자동 다시 배포가 메모리를 기다릴 때 그만두면 배포 명령 안 누름 · 정기 점검은 무관', async () => {
  reset({ followAid: 'gone' });
  let st = board.loadState(); st.deployRuns = { demo: { result: 'fail', at: new Date().toISOString(), end: new Date().toISOString() } };
  assert.equal(board.deployCancelable(st, 'demo'), null, '실패 뒤 남은 표시');
  st.paused.demo = { gate: 'check', steps: ['deploy'], runnerPending: true }; assert.equal(board.deployCancelable(st, 'demo'), null, '정기 점검');
  const oc = runner.check, os0 = runner.start; let n = 0;
  runner.start = async () => { n++; return { ok: true, runId: 'x' }; }; runner.check = async () => [{ code: 'approved', ok: true, text: 'ok' }];
  try {
    for (const via of ['auto', 'button']) {
      reset(); st = board.loadState(); st.deployRuns = {}; st.paused.demo = { gate: 'deploy', runnerPending: true, runnerVia: via === 'auto' ? 'auto' : undefined };
      assert.equal(board.deployBookCancel(st, proj, '__OWNER__').kind, 'follow'); board.saveState(st);
      assert.equal((await board.runnerGo(proj, via, { prepOk: true, by: '__OWNER__' })).cancelled, true); assert.equal(n, 0, via);
    }
    reset(); assert.equal((await board.runnerGo(proj, 'auto', { prepOk: true, by: '__OWNER__' })).ok, true); assert.equal(n, 1, '안 누르면 그대로 나감');
  } finally { runner.check = oc; runner.start = os0; }
});

test('업데이트 뒤 첫 켜기 — 옛 판에서 카드를 닫아 취소한 예약은 되살아나지 않음 · 딱 한 번만 · 카드가 있으면 그대로', () => {
  assert.ok(board.loadProjects().find((p) => p.key === 'demo'), '시험 상황판에 demo 솔루션');
  const boot = (ch, o) => {
    reset(ch); const st = board.loadState(); delete st.deployBookV; st.deployRuns = {}; Object.assign(st, o || {}); board.saveState(st);
    board.deployBookMigrate(); return board.loadState();
  };
  const live = { paused: { demo: { gate: 'deploy', runnerPending: true } } };
  let st = boot({ followAid: 'gone' }, live);
  assert.ok(st.deployAuto.demo.cancelled, '준비 방이 도는 중 닫음'); assert.equal(st.deployBookV, 1);
  assert.ok(Object.values(st.asks).some((a) => a.deployBook === 'off' && /업데이트 전에/.test(a.question)), '까닭 카드');
  for (const kind of ['verify', 'unblock']) assert.equal(boot({ pending: { kind, aid: 'gone', fixQid: 'q1' } }).deployAuto.demo, undefined, kind);
  st = boot({ pending: { kind: 'retry', noticeAt: new Date().toISOString(), noticeAid: 'gone', fixQid: 'q1' } });
  assert.equal(st.deployAuto.demo.pending, undefined, '예고 카드를 닫음'); assert.equal(st.deployAuto.demo.gaveUpFor, 'q1');
  assert.ok(boot({ pending: { kind: 'retry', fixQid: 'q1' } }).deployAuto.demo.pending, '예고 전이면 그대로');
  assert.ok(boot({ pending: { kind: 'verify', aid: 'k1', fixQid: 'q1' } }, { asks: { k1: { aid: 'k1', project: 'demo', title: 't', question: 'q' } } }).deployAuto.demo.pending, '카드가 있으면 그대로');
  // 두 번째 켜기부터는 카드가 없어도 취소 아님
  reset({ pending: { kind: 'verify', aid: 'gone', fixQid: 'q1' } }); board.deployBookMigrate();
  assert.ok(board.loadState().deployAuto.demo.pending, '새 판에서 카드를 확인한 예약은 그대로');
});

test('«이번 제외 <hid>» — 막음은 남고 이 커밋에서만 안 셈 · 다시 걸거나 커밋이 바뀌거나 다른 막음이 있으면 막음 (2026-12-27)', () => {
  const at = new Date().toISOString(), H = Object.assign({ at }, HOLD_FABLE);
  const go = (rep, holds) => { reset({ holdsAtPress: [H] }, holds || [H]); board.deployFollowPre(proj, 'button', { prepOk: true, room: prep(rep) }); };
  const line = (c) => '✅ 배포 준비 끝\n이번 제외 r12cf1568 @' + c + ': qz.js 는 미커밋 — HEAD 에 없음\n', ok = line(git('rev-parse', 'HEAD').slice(0, 9));
  go(line('0000000ab')); assert.equal(board.holdsSkipped(proj), false, '확인한 커밋이 지금 HEAD 가 아님');
  go(ok); assert.equal(board.holdsSkipped(proj), true); assert.ok(board.loadState().deployHold.demo.r12cf1568, '막음은 그대로 남음');
  go('✅ 배포 준비 끝\n'); assert.equal(board.holdsSkipped(proj), false, '근거 줄이 없으면 막음');
  go(ok, [H, HOLD_OWNER]); assert.equal(board.holdsSkipped(proj), false, '주인 막음이 있으면 막음');
  go(ok); { const st = board.loadState(); st.deployHold.demo.r12cf1568.at = '2030-01-01T00:00:00Z'; board.saveState(st); } assert.equal(board.holdsSkipped(proj), false, '다시 건 막음');
  go(ok); git('commit', '-q', '--allow-empty', '-m', 'next'); assert.equal(board.holdsSkipped(proj), false, '커밋이 바뀜');
  assert.match(board.deployPrepText(proj, [H]), /이번 제외 <hid> @<커밋>/);
  assert.match(board.deployPrepText(proj, [H]), /들어가기 전에는 배포하지 말라/);
});

test('배포 확인 창 — 방 막음 + 지난 실패면 «다시 배포» 를 고를 수 있음(OK 만 있는 막다른 창 아님) · 진짜 막힘이면 알림', async () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const a = html.indexOf('  function gateAct('), b = html.indexOf('  // 일시정지 — scope', a);
  const run = async (blocked, checks) => {
    const sent = [], seen = { alert: 0, choose: 0 }; let n = 0;
    const post = async (u, body) => { sent.push(JSON.parse(JSON.stringify(body))); return n++ ? { ok: true, _status: 200, message: 'ok' } : { _status: 409, code: 'RUNNER_BLOCKED', message: 'm', checks, blocked, needAck: blocked.includes('last-run') }; };
    const f = new Function('post', 'choose', 'window', 'K', 'EN', 'toast', 'load', 'fmt', 'needDialog', 'lastSig', html.slice(a, b) + '\nreturn gateAct;')(
      post, async (t, m, o) => { seen.choose++; seen.text = m; return o.find((x) => x.v === 'ack').v; }, { alert: () => { seen.alert++; } }, (k) => k, false, () => {}, () => {}, String, null, '');
    const r = await f('/x', { typed: 'demo' }, null); return { r, sent, seen };
  };
  const checks = [{ code: 'conf', ok: true, text: '명령' }, { code: 'hold', ok: false, text: '막음 표식' }, { code: 'last-run', ok: false, text: '지난 배포 fail' }];
  const x = await run(['last-run'], checks);
  assert.equal(x.seen.alert, 0); assert.equal(x.r.ok, true); assert.equal(x.sent[1].ack, true); assert.match(x.seen.text, /배포를 막지 않아요/);
  const y = await run(['hold', 'last-run'], checks);
  assert.equal(y.seen.alert, 1); assert.equal(y.sent.length, 1);
});
