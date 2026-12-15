// 배포 실패 고치기가 «멈췄던 방 이어서» 보다 먼저 시작되는가
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadBoard } = require('./sandbox');
const { board, sb } = loadBoard();
test.after(() => sb.cleanup());

const now = Date.now(), at = new Date(now).toISOString();
const fix = { qid: 'qfix', project: 'demo', title: '배포 실패 원인 고치기', deployFix: true, front: true, task: 'x', createdAt: at };
const resume = { qid: 'unpark1', project: 'demo', title: '이어서: A', resumeSessionId: 's1', fromPark: true, task: 'y', createdAt: at };
const gate = { qid: 'g1', project: 'demo', gate: 'deploy', task: '/배포', createdAt: at };
const plain = { qid: 'p1', project: 'demo', title: '보통 일', task: 'z', createdAt: at };

test('queueOrder — gate → 배포 실패 고치기 → 이어서 → 나머지 (이어서가 앞에 있어도)', () => {
  const o = board.queueOrder([resume, plain, fix, gate], board.loadProjects(), now, { queue: [], paused: {}, parked: {} });
  assert.deepEqual(o.map((q) => q.qid), ['g1', 'qfix', 'unpark1', 'p1']);
});

test('clearPause — 일시정지가 풀리며 넣는 «이어서» 일은 고치기 뒤', () => {
  const st = board.loadState();
  st.queue = [fix, plain];
  st.paused = { demo: { at, gate: 'deploy' } };
  st.parked = { s1: { sessionId: 's1', id: 'r1', name: 'A', project: 'demo', cwd: '/tmp', at, ok: true, forced: true } };
  board.saveState(st);
  const freed = board.clearPause('demo');
  assert.equal(freed.length, 1);
  const q = board.loadState().queue.map((x) => x.qid);
  assert.equal(q[0], 'qfix'); assert.ok(q[1].startsWith('unpark')); assert.equal(q[2], 'p1');
});

test('queueTick — 다른 방이 일하는 중이어도 배포 실패 고치기는 바로 시작', async () => {
  const fs = require('fs'), path = require('path');
  const st = board.loadState();
  st.queue = [Object.assign({}, fix, { qid: 'qfix2' }), Object.assign({}, plain, { qid: 'p2' })]; st.paused = {}; st.parked = {};
  board.saveState(st);
  board.setJustWoke('demo', Date.now());   // 방금 다른 방이 깨어남 = «사용 중»
  await board.queueTick();
  board.setJustWoke('demo', null);
  const q = board.loadState().queue.map((x) => x.qid);
  assert.ok(!q.includes('qfix2'), '고치기는 시작돼 대기열에서 빠짐: ' + q.join(','));
  assert.ok(q.includes('p2'), '보통 일은 기다림');
  void fs; void path;
});
