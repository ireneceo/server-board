//
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadBoard } = require('./sandbox');
const { board, sb } = loadBoard();
test.after(() => sb.cleanup());
const item = { qid: 'g1', gate: 'deploy', runner: true };
const start = (paused, extra) => { const s = board.loadState(); Object.assign(s, { paused: paused ? { demo: paused } : {}, queue: [], deployAuto: {}, deployRuns: {}, deployStopped: {}, prodSeen: {} }, extra || {}); return s; };

test('일시정지 중에 누른 배포 — 일시정지를 이어받고 버튼에 진행 표시 · 끝나면 걸어 둔 일시정지로', () => {
  const mine = { at: '2026-12-27T07:00:00Z', mode: 'queue' };
  const s = start(mine);
  assert.equal(board.gateTakePause(s, 'demo', item), true);
  assert.equal(s.paused.demo.gateQid, 'g1'); assert.deepEqual(s.paused.demo.under, mine);
  Object.assign(s.paused.demo, { gateRoom: 'prep1', gateStartedAt: new Date().toISOString(), runnerPending: true });
  assert.equal(board.deployState(s, [], 'demo', Date.now()).phase, 'run');
  board.saveState(s); board.clearPause('demo', s.paused.demo.under);
  assert.deepEqual(board.loadState().paused.demo, mine);
});

test('배포 방을 멈춰서 생긴 일시정지 — 새 배포가 대신하고 되돌리지 않음', () => {
  const s = start({ at: 'x', mode: 'queue', fromGate: 'deploy', gateRoom: 'old' });
  assert.equal(board.gateTakePause(s, 'demo', item), true); assert.equal(s.paused.demo.under, undefined);
});

test('개발완료·정기 점검은 __OWNER__ 일시정지를 넘지 않음 · 다른 배포가 쥔 것도 안 뺏음', () => {
  assert.equal(board.gateTakePause(start({ at: 'x' }), 'demo', { qid: 'c1', gate: 'check', steps: ['deploy'] }), false);
  const s = start({ at: 'x', gate: 'deploy', gateQid: 'other', runnerPending: true });
  assert.equal(board.gateTakeAtStart(s, 'demo', item), false); assert.equal(s.paused.demo.gateQid, 'other');
});

test('시작할 때 — 일시정지가 풀렸거나 개발완료가 쥐고 있었어도 배포가 쥠', () => {
  for (const p of [null, { at: 'x', gate: 'devdone', gateQid: 'd1' }]) { const s = start(p); assert.equal(board.gateTakeAtStart(s, 'demo', item), true); assert.equal(s.paused.demo.gateQid, 'g1'); }
});

test('모든 작업 다시 시작 — 도는 배포는 두고, 되돌릴 일시정지는 없앰', () => {
  const s = start({ at: 'x', gate: 'deploy', gateQid: 'g1', under: { at: 'y' } }); board.saveState(s); board.clearPause('all');
  const p = board.loadState().paused.demo; assert.equal(p.gateQid, 'g1'); assert.equal(p.under, undefined);
});

test('준비 중에 다시 시작을 누르면 버튼에 까닭', () => {
  const s = start({ at: 'x', gate: 'deploy', gateQid: 'g1', runnerPending: true }); board.saveState(s); board.clearPause('demo');
  assert.equal(board.deployState(board.loadState(), [], 'demo', Date.now()).phase, 'bookstop');
});

test('눌렀는데 어디에도 이어지지 않은 배포 — 누르기 전처럼 보이지 않음 · 배포가 돌았으면 안 뜸', () => {
  const now = Date.now(), at = new Date(now - 5 * 60000).toISOString();
  const s = start({ at, mode: 'queue' }, { deployAuto: { demo: { pressedAt: at } } });
  const d = board.deployState(s, [], 'demo', now); assert.equal(d.phase, 'bookstop'); assert.match(d.why, /시작되지 않음/);
  s.prodSeen = { demo: { at: new Date(now).toISOString() } };
  assert.equal(board.deployLostPress(s, 'demo', now), null);
});

test('준비 방이 일하는 중·허락 창에 멈춤 — «시작 직전» 이 아니라 준비 중 · 답 기다림', () => {
  const now = Date.now(), s = start({ at: new Date(now).toISOString(), gate: 'deploy', gateQid: 'g1', gateRoom: 'prep1', gateStartedAt: new Date(now).toISOString(), runnerPending: true });
  const room = (code, turnOpen) => [{ id: 'prep1', project: 'demo', kind: 'background', name: '배포 준비', alive: true, turnOpen, status: { code } }];
  assert.equal(board.deployState(s, room('working', true), 'demo', now).phase, 'prep');
  const d = board.deployState(s, room('waiting', true), 'demo', now); assert.equal(d.phase, 'ask'); assert.equal(d.room, 'prep1');
  assert.equal(board.deployState(s, room('done', false), 'demo', now).pending, true);
});
