// 다른 Claude 계정으로 시작한 대화를 지금 로그인으로 깨웠을 때 — «This session belongs to another account» 창에서 멈춘 방
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadBoard } = require('./sandbox');

const { board, sb } = loadBoard();
test.after(() => sb.cleanup());
const SID = 'abcd1234-0000-0000-0000-000000000000';
const jobState = (detail) => {
  const d = path.join(sb.home, '.claude', 'jobs', SID.slice(0, 8));
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'state.json'), JSON.stringify({ state: 'working', detail }));
};

test('방 일 상태의 «다른 계정» 문구를 알아봄', () => {
  jobState('This session belongs to another account');
  assert.equal(board.jobAcctOther(SID), true);
  jobState('Prompt is too long');
  assert.equal(board.jobAcctOther(SID), false);
});

test('그 창에서 멈춘 방 — 질문(답 기다림)이 아니라 «새 방으로 이어 감»', () => {
  jobState('This session belongs to another account');
  const a = { kind: 'background', pid: 123, id: SID.slice(0, 8), sessionId: SID, status: 'waiting', waitingFor: 'dialog open', state: 'blocked', name: 'x' };
  const s = board.judge(a, { lastReport: '🕓 나중에 — 직접 할 일 기다림' }, Date.now());
  assert.equal(s.code, 'stopped');
  assert.equal(s.acctOther, true);
  assert.equal(s.resolve.auto, true);
});

test('넘김 — 새 방 대기열에 넣고, 그 창 때문에 올라간 빈 질문 카드는 뺌 · 글에 까닭(다른 계정)', () => {
  jobState('This session belongs to another account');
  const now = Date.now();
  const st = { queue: [], completed: {}, userStopped: {}, fableWait: {}, asks: {
    ask1: { room: SID.slice(0, 8), bySetAside: true, question: '(질문 내용을 읽지 못함 — 방을 열어 마지막 대화를 보세요)' },
    ask2: { room: 'other123', bySetAside: true } } };
  const r = { kind: 'background', id: SID.slice(0, 8), sessionId: SID, alive: false, project: 'demo', name: '결과 이어받기', cwd: sb.root,
    lastActivity: now - 10 * 24 * 3600e3, status: { code: 'stopped', acctOther: true } };   // 오래된 방이어도 넘김
  assert.equal(board.handoverRooms([r], st, now), true);
  assert.equal(st.queue.length, 1);
  assert.match(st.queue[0].task, /다른|another/);
  assert.ok(!st.asks.ask1);
  assert.ok(st.asks.ask2);
  assert.equal(board.handoverRooms([r], st, now), false);   // 두 번 넣지 않음
});

test('대화가 너무 긴 방은 예전 글 그대로', () => {
  const t = board.handoverText({ id: 'zz', sessionId: 'zz000000-x', name: 'n', cwd: sb.root }, '', 'long');
  assert.match(t, /Prompt is too long/);
  assert.doesNotMatch(t, /belongs to another account/);
});
