// 다른 솔루션 배포 중에 누른 배포 — 거절하지 않고 기다렸다가 이어서
//
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadBoard } = require('./sandbox');

const { board, sb } = loadBoard({ projects: undefined });
test.after(() => sb.cleanup());
// 두 솔루션 — demo(누른 쪽) · other(배포 중)
fs.writeFileSync(path.join(sb.home, 'dev-server', 'projects.json'), JSON.stringify([
  { key: 'demo', name: 'Demo', dir: path.join(sb.root, 'proj'), stateFile: 'session-state.md', prodLabel: 'prod' },
  { key: 'other', name: 'Other', dir: path.join(sb.root, 'proj2'), stateFile: 'session-state.md', prodLabel: 'prod' },
]));
const runner = board.runner;
const lockFile = path.join(sb.dir, 'deploy.lock');

function reset() {
  const st = board.loadState();
  st.queue = []; st.asks = {}; st.paused = {}; st.deployRuns = {}; st.deployAuto = {};
  board.saveState(st);
  try { fs.unlinkSync(lockFile); } catch (_) {}
  runner._running.clear();
}

test('다른 솔루션 실행기가 잠금을 쥐고 돎 → otherRunnerDeploy·deployBusyElsewhere 가 잡음 · 자기 잠금은 아님', () => {
  reset();
  assert.equal(board.otherRunnerDeploy(board.loadState(), 'demo'), null);
  fs.writeFileSync(lockFile, JSON.stringify({ key: 'other', runId: 'r1', pid: process.pid, at: new Date().toISOString() }));
  assert.equal(board.otherRunnerDeploy(board.loadState(), 'demo'), 'other');
  assert.equal(board.otherRunnerDeploy(board.loadState(), 'other'), null, '자기 배포는 «다른 솔루션» 아님');
  assert.equal(board.deployBusyElsewhere(board.loadState(), [], 'demo', Date.now()), true);
  assert.equal(board.deployElsewhereName(board.loadState(), [], 'demo', Date.now()), 'Other');
  // 죽은 잠금(프로세스 없음)은 «도는 중» 아님
  fs.writeFileSync(lockFile, JSON.stringify({ key: 'other', runId: 'r1', pid: 2147480000, at: new Date().toISOString() }));
  assert.equal(board.otherRunnerDeploy(board.loadState(), 'demo'), null);
});

test('준비 방 없는 실행기 배포(gateRoom 없음)도 2분 지나서까지 «다른 배포 중» 으로 봄', () => {
  reset();
  const st = board.loadState();
  st.paused.other = { at: new Date(Date.now() - 30 * 60000).toISOString(), gate: 'deploy', gateQid: 'q1', gateRunner: 'r1', gateStartedAt: new Date(Date.now() - 30 * 60000).toISOString() };
  board.saveState(st);
  assert.equal(board.deployBusyElsewhere(board.loadState(), [], 'demo', Date.now()), true);
  // 메모리 비켜 주기(memhold)는 배포가 아님
  const s2 = board.loadState(); s2.paused = { other: { at: new Date().toISOString(), gate: 'memhold', for: 'demo' } }; board.saveState(s2);
  assert.equal(board.deployBusyElsewhere(board.loadState(), [], 'demo', Date.now()), false);
});

test('대기열 배포 — 막힘 까닭 deployElsewhere + 어느 솔루션 · 머리 줄 «접수됨 — Other 배포 끝나기를 기다려요»', () => {
  reset();
  fs.writeFileSync(lockFile, JSON.stringify({ key: 'other', runId: 'r1', pid: process.pid, at: new Date().toISOString() }));
  const q = Object.assign(board.gateItem('deploy', 'demo', ''), { runner: true });
  const st = board.loadState(); st.queue = [q]; st.paused.demo = { at: new Date().toISOString(), gate: 'deploy', gateQid: q.qid }; board.saveState(st);
  const s = board.loadState();
  const b = board.gateBlock(s, [], 'demo', q, Date.now(), Date.now());
  assert.deepEqual(b, { why: 'deployElsewhere', other: 'Other' });
  const d = board.deployState(s, [], 'demo', Date.now());
  assert.equal(d.phase, 'prep'); assert.equal(d.block.other, 'Other');
  assert.match(board.gateHoldText(s.paused.demo, true, 'Other'), /접수됨 — Other 배포가 끝나기를 기다려요/);
  assert.doesNotMatch(board.gateHoldText(s.paused.demo, true, 'Other'), /곧 열려요/);
});

test('준비 끝(runnerPending)인데 다른 배포가 돎 → 누르지 않고 기다림(«배포 안 함» 카드 없음) · 버튼 «Other 배포 끝나기 기다림»', async () => {
  reset();
  fs.writeFileSync(lockFile, JSON.stringify({ key: 'other', runId: 'r1', pid: process.pid, at: new Date().toISOString() }));
  const st = board.loadState();
  st.paused.demo = { at: new Date().toISOString(), gate: 'deploy', gateQid: 'qx', runnerPending: true, runnerBy: '__OWNER__', gateStartedAt: new Date().toISOString() };
  board.saveState(st);
  await board.gateUnpauseTick();
  const s = board.loadState();
  assert.ok(s.paused.demo && s.paused.demo.runnerPending, '일시정지·대기 그대로');
  assert.ok(!Object.values(s.asks).some((a) => /배포 안 함|did not start|시작 못 함/.test(a.title || '')), '거절 카드 없음');
  assert.ok(!(s.deployRuns || {}).demo, '배포 명령 안 누름');
  const d = board.deployState(s, [], 'demo', Date.now());
  assert.equal(d.pending, true); assert.equal(d.waitOther, 'Other');
});
