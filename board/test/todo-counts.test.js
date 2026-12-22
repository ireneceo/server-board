// 직접 할 일 숫자 한 벌 — 맨 위 파란 칸·솔루션 카드·«AI 에게» 단추가 같은 함수로 셈
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadBoard } = require('./sandbox');
const { board, sb } = loadBoard({ projects: undefined, mac: 'files' });
test.after(() => sb.cleanup());

const at = '2026-12-15T19:44:16.768Z';
const card = (aid, extra) => Object.assign({ aid, kind: 'todo', project: 'demo', title: aid, createdAt: '2026-12-01T00:00:00Z' }, extra || {});
function mkState() {
  return {
    queue: [{ qid: 'qwait', project: 'demo', task: 'x', ref: 'browsetodo:all:demo:qwait', createdAt: at }],
    qStarted: { qrun: { id: 'rrun' }, qdone: { id: 'rdone' }, qgone: { id: 'rgone' } },
    macRunner: { off: false },
    macJobs: { m1: { tid: 'tmac', state: 'wait' } },
    completed: { s: { id: 'rdone', report: '✅\n- 1 | 사람이 해야 함 | tperson | 녹음' } },
    asks: { topen: card('topen'), tq: card('tq'), trun: card('trun'), tperson: card('tperson'), tgone: card('tgone'), tmac: card('tmac'), twait: card('twait', { after: '2099-01-01' }) },
    browseJobs: {
      tq: { qid: 'qwait', kind: 'todo', at }, trun: { qid: 'qrun', kind: 'todo', at },
      tperson: { qid: 'qdone', kind: 'todo', at }, tgone: { qid: 'qgone', kind: 'todo', at },
    },
  };
}
const rooms = [{ id: 'rrun', alive: true, status: { code: 'working' } }];

test('카드마다 상태 하나 — 대기열은 «기다림», 판정 없이 사라진 일은 다시 맡길 수 있음, 컴퓨터 연결 전 크롬 일은 사람 몫', () => {
  const st = mkState();
  const s = (k) => board.todoAiState(st, st.asks[k], rooms);
  assert.equal(s('topen'), 'open');
  assert.equal(s('tq'), 'queued');
  assert.equal(s('trun'), 'running');
  assert.equal(s('tperson'), 'person');
  assert.equal(s('tgone'), 'open');
  assert.equal(s('tmac'), 'macOff');
  st.macRunner = { off: false, seenAt: at };
  assert.equal(s('tmac'), 'mac');
  st.macRunner = { seenAt: at };   // 안 켠 서버 — 옛 크롬 일은 세지 않음(다시 AI 에게 맡길 수 있음)
  assert.equal(s('tmac'), 'open');
});

test('AI 방이 남은 단계만 고쳐 올린 카드는 «사람 몫» 그대로 · 다른 방이 고쳐 올리면 다시 맡길 수 있음 (12-22)', () => {
  const st = mkState(), later = '2026-12-15T19:50:00.000Z';
  st.asks.tperson.postedAt = later;
  assert.equal(board.todoAiState(st, st.asks.tperson, rooms), 'open');       // 누가 고쳤는지 모름 → 다시 맡길 수 있음
  st.asks.tperson.triedQid = 'qdone';
  assert.equal(board.todoAiState(st, st.asks.tperson, rooms), 'person');     // 해 본 방 자신이 고침
  delete st.asks.tperson.triedQid;
  const rm = (t) => [{ id: 'rdone', status: { code: 'done' }, lastReport: st.completed.s.report, lastReportAt: Date.parse(t) }];
  assert.equal(board.todoAiState(st, st.asks.tperson, rm('2026-12-15T19:51:00Z')), 'person');   // 고친 뒤 나온 판정
  assert.equal(board.todoAiState(st, st.asks.tperson, rm('2026-12-15T19:49:00Z')), 'open');     // 판정 뒤에 고침
  st.asks.trun.postedAt = later;
  assert.equal(board.todoAiState(st, st.asks.trun, rooms), 'running');       // 하는 중에 고쳐 올려도 또 맡기지 않게
});

test('솔루션 숫자 = 파란 칸 셈(미룸·기다림 뺌) · 나눈 숫자 합 = 전체 · 단추 숫자는 그 일부', () => {
  const st = mkState();
  const asks = Object.values(st.asks).map((a) => (a.aid === 'twait' ? Object.assign({}, a, { waiting: board.todoWaiting(st, a, Date.now()) }) : a))
    .concat([{ from: 'state', owner: true, project: 'demo', title: '메모' }, { from: 'state', owner: true, project: 'demo', title: '미룸', deferred: { at } }]);
  const c = board.todoCountsView(st, asks, rooms).demo;
  assert.equal(c.all, 7);      // 카드 6(twait 뺌) + 메모 1(미룸 뺌)
  assert.equal(c.memo, 1);
  assert.equal(c.open + c.queued + c.running + c.person + c.mac + c.macOff + c.memo, c.all);
  assert.equal(c.queued, 1); assert.equal(c.running, 1); assert.equal(c.open, 2); assert.equal(c.macOff, 1);
  assert.equal(c.qPos, 1);
  const btn = board.browseTodoTargets(st, rooms, 'demo').map((t) => t.aid).sort();
  assert.ok(board.todoWaiting(st, st.asks.twait, Date.now()));
  assert.deepEqual(btn, ['tgone', 'topen']);   // 날짜 전 카드(twait)는 파란 칸에 없으니 단추에도 없음
});

test('작업기록 줄이 카드 번호·«#번호» 로 카드와 겹치면 세지 않음', () => {
  const st = { asks: { todomxpfat3n: card('todomxpfat3n', { title: '#479 고객에게 연장 기준 정정 안내 보내기' }) } };
  assert.equal(board.memoDupOfCard('남은 것(__OWNER__ 판단): #479 고객에게 바뀐 내용 안내(외부 발송)', 'demo', st), true);
  assert.equal(board.memoDupOfCard('상황판 카드 todomxpfat3n', 'other', st), true);
  assert.equal(board.memoDupOfCard('#480 다른 일', 'demo', st), false);
  assert.equal(board.memoDupOfCard('다음 할 일: validate 배열 거절', 'demo', st), false);
});

test('«AI 에게 맡기기» 일은 대기열에서 보통 개발 일 앞(크기·나이 줄에 안 섬)', () => {
  const now = Date.parse('2026-12-16T02:00:00Z');
  const list = [
    { qid: 'a', project: 'demo', task: '짧은 개발 일', createdAt: '2026-12-16T01:00:00Z' },
    { qid: 't', project: 'demo', task: 'x'.repeat(6000), ref: 'browsetodo:all:demo:t', createdAt: '2026-12-15T19:44:00Z' },
    { qid: 'r', project: 'demo', task: '이어서', resumeSessionId: 's1', createdAt: '2026-12-16T01:30:00Z' },
  ];
  const order = board.queueOrder(list, [], now, { queue: list }).map((q) => q.qid);
  assert.deepEqual(order, ['r', 't', 'a']);
});
