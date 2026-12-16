// 🤖 «직접 할 일 n개 AI 가 먼저 해 보기» — 이미 해 본 카드는 고쳐 올리기 전엔 다시 세지 않음
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadBoard } = require('./sandbox');
const { board, sb } = loadBoard({ projects: undefined });
test.after(() => sb.cleanup());

test('해 본 카드는 빠지고, 그 뒤 고쳐 올리면 다시 셈', () => {
  const at = '2026-12-10T02:39:21.991Z';
  const st = {
    queue: [], qStarted: {}, macJobs: {},
    asks: {
      todoa: { aid: 'todoa', kind: 'todo', project: 'demo', title: 'A', createdAt: '2026-12-01T00:00:00Z' },                       // 해 봄 · 옛 카드(postedAt 없음)
      todob: { aid: 'todob', kind: 'todo', project: 'demo', title: 'B', createdAt: '2026-12-01T00:00:00Z', postedAt: '2026-12-10T05:00:00Z' },   // 해 본 뒤 고쳐 올림
      todoc: { aid: 'todoc', kind: 'todo', project: 'demo', title: 'C', createdAt: '2026-12-10T06:00:00Z', postedAt: '2026-12-10T06:00:00Z' },   // 새 카드
    },
    browseJobs: { todoa: { qid: 'q1', kind: 'todo', at }, todob: { qid: 'q1', kind: 'todo', at } },
  };
  assert.equal(board.todoTried(st, st.asks.todoa), true);
  assert.equal(board.todoTried(st, st.asks.todob), false);
  assert.equal(board.todoTried(st, st.asks.todoc), false);
  assert.deepEqual(board.browseTodoTargets(st, [], 'demo').map((t) => t.aid).sort(), ['todoa', 'todob', 'todoc']);
  st.qStarted.q1 = { id: 'r1' };
  st.completed = { s1: { id: 'r1', report: '✅ 완료\n- 1 | 사람이 해야 함 | todoa | 녹음' } };
  assert.deepEqual(board.browseTodoTargets(st, [], 'demo').map((t) => t.aid).sort(), ['todob', 'todoc']);
});

test('보고에서 카드마다 AI 결과 한 줄', () => {
  const rep = '✅ 완료 — 직접 할 일 2개\n\n- 1 | 사람이 해야 함 | todoa | 녹음은 사람만\n- 2 | 맥 크롬에 넘김 | todob | 순서 넘김';
  assert.deepEqual(board.todoVerdict(rep, 'todoa'), { verdict: 'person', line: '녹음은 사람만' });
  assert.equal(board.todoVerdict(rep, 'todob').verdict, 'mac');
  assert.equal(board.todoVerdict(rep, 'todoz'), null);
});
