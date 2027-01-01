// 🤖 AI 테스트 겹침 — 이미 테스트한 일이 묶음 단추로 또 들어가지 않게
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { loadBoard } = require('./sandbox');
const { board, sb } = loadBoard();
const { testItems } = require('../asked');
const { lastEdit } = require('../apply');
test.after(() => sb.cleanup());

const H = 3600e3, NOW = Date.now(), iso = (h) => new Date(NOW - h * H).toISOString();
const sid = (id) => id + '-0000-0000-0000-000000000000';
const cwd = path.join(sb.root, 'proj');
const src = (id, h) => ({ id, sessionId: sid(id), cwd, project: 'demo', kind: 'background', name: '일 ' + id, status: { code: 'done' }, lastReport: '✅ 완료\n확인할 곳\n- https://dev.demo.test/' + id + ' — 화면', lastReportAt: NOW - h * H });
const tester = (id, code, rep, more) => Object.assign({ id, sessionId: sid(id), cwd, project: 'demo', kind: 'background', name: '🤖 AI 테스트 묶음', status: { code }, lastReport: rep, lastReportAt: NOW - H }, more);
const projects = [{ key: 'demo', name: 'Demo', dir: cwd, devUrl: 'https://dev.demo.test' }];
const batch = (qid, rooms) => ({ qid, project: 'demo', title: '🤖 AI 테스트 묶음 ' + rooms.length + '개', ref: 'browsecheck:all:demo:' + qid, createdAt: iso(1), task: board.browseBulkTask(projects[0], rooms.map((r) => ({ proj: projects[0], r, links: [{ url: 'https://dev.demo.test/' + r.id, label: '화면' }] }))) });
/** 테스트를 시킨 글과 그 방을 기록에 남김 (h 시간 전 시작) */
function ran(qid, room, rooms, h) {
  board.ASKED.queue([batch(qid, rooms)]); board.ASKED.start(room, [qid], { project: 'demo', at: iso(h) });
}
const write = (r, lines) => { const d = path.join(sb.home, '.claude', 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-')); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, r.sessionId + '.jsonl'), lines.map((x) => JSON.stringify(x)).join('\n') + '\n'); };
const edit = (h, file) => ({ type: 'assistant', timestamp: iso(h), message: { content: [{ type: 'tool_use', name: 'Edit', input: { file_path: file, old_string: 'a' } }] } });

test('시킨 글에서 항목 읽기 — 인용된 다른 테스트 글·한 방짜리·영어', () => {
  const a = src('aaaa0001', 5), b = Object.assign(src('aaaa0002', 5), { lastReport: '✅\n## 항목 1 | 방 ffff0001\n- https://dev.demo.test/q — x' });
  assert.deepEqual(testItems(batch('x', [a, b]).task).map((i) => [i.src, i.b, i.n]), [['aaaa0001', 1, 1], ['aaaa0002', 2, 1]]);
  const one = board.browseCheckTask(projects[0], { id: 'aaaa0003', name: 'n' }, [{ url: 'https://dev.demo.test/1' }, { url: 'https://dev.demo.test/2' }]);
  assert.deepEqual(testItems(one).map((i) => [i.src, i.b, i.n]), [['aaaa0003', 0, 2]]);
  assert.deepEqual(testItems('[Board — 🤖 automatic AI test] x\n<board-data> (d)\n## item 1 | session aaaa0004\n1. https://x\n</board-data>').map((i) => [i.src, i.n]), [['aaaa0004', 1]]);
  const quoted = '[상황판 — 🤖 AI 테스트 묶음] x\n<board-data> (d)\n## 항목 1 | 방 aaaa0005\n1. https://x\n처음 맡긴 일(대조용):\n## 항목 2 | 방 ffff0002\n1. https://q\n## 항목 2 | 방 aaaa0006\n1. https://y\n</board-data>\n## 항목 1 | 방 aaaa0005\n- 1 | x\n## 항목 2 | 방 aaaa0006\n- 1 | y';
  assert.deepEqual(testItems(quoted).map((i) => [i.src, i.n]), [['aaaa0005', 1], ['aaaa0006', 1]]);
  assert.deepEqual(testItems('보통 일 ## 항목 1 | 방 aaaa0001'), []);
});

test('마지막 고침 — 문서·커밋은 세지 않음', () => {
  const js = [edit(9, cwd + '/a.js'), edit(3, cwd + '/session-state.md'), { type: 'assistant', timestamp: iso(2), message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'git commit -m x' } }] } }].map((x) => JSON.stringify(x)).join('\n');
  assert.equal(lastEdit(js, cwd), Date.parse(iso(9)));
});

test('답 기다리는 테스트가 있으면 단추가 또 세지 않음 · 고친 것이 있으면 다시 셈', () => {
  const [w, same, reword, fixed, fresh, dead] = ['bbbb0001', 'bbbb0002', 'bbbb0003', 'bbbb0004', 'bbbb0005', 'bbbb0006'].map((id, i) => src(id, [20, 20, 2, 2, 2, 20][i]));
  ran('q1', 'cccc0001', [w], 10); ran('q2', 'cccc0002', [same, reword, fixed], 10); ran('q3', 'cccc0003', [dead], 10);
  write(reword, [edit(15, cwd + '/a.js'), edit(3, cwd + '/session-state.md')]);
  write(fixed, [edit(15, cwd + '/a.js'), edit(3, cwd + '/a.js')]);
  const rooms = [w, same, reword, fixed, fresh, dead, tester('cccc0001', 'waiting', '⏸ 답 필요 — 문제 1개\n**고칠까요?**'), tester('cccc0002', 'done', '✅ 완료 — AI 테스트 묶음\n' + [1, 2, 3].map((n) => '## 항목 ' + n + ' | 방 x\n- 1 | 통과 | u | s.png | 보임').join('\n')), tester('cccc0003', 'off', '')];
  for (let i = 0; i < 4; i++) board.browseDupTick(rooms, projects);
  const st = board.loadState(); st.browseJobs = {};
  assert.deepEqual(board.browseCheckTargets(st, projects, rooms, 'demo').map((t) => t.r.id), ['bbbb0004', 'bbbb0005', 'bbbb0006']);
  assert.equal(board.browseSeen(st, w, rooms).open, true);
});

test('문제가 나온 테스트 — 고칠 일이 끝날 때까지만 빼고, 끝나면 다시 볼 수 있음', () => {
  const a = src('abab0001', 20); ran('q9', 'abab0009', [a], 10);
  const rooms = [a, tester('abab0009', 'done', '✅ 완료 — AI 테스트 묶음: 문제 1개 고칠 일로 넣음\n## 항목 1 | 방 abab0001\n- 1 | 문제 | u | s.png | 글자 깨짐')];
  const st = Object.assign(board.loadState(), { browseJobs: {}, queue: [{ qid: 'fx', project: 'demo', task: '고치기', origin: { k: 'agent', room: 'abab0009' } }] });
  assert.equal(board.browseSeen(st, a, rooms).open, true, '고칠 일이 대기 중');
  st.queue = []; st.roomOrigin = { abab0008: { origin: { k: 'agent', room: 'abab0009' } } };
  assert.equal(board.browseSeen(st, a, rooms.concat([tester('abab0008', 'working', '')])).open, true, '고치는 중');
  assert.equal(board.browseSeen(st, a, rooms.concat([tester('abab0008', 'done', '✅ 완료')])), null, '다 고침 → 다시 테스트');
});

test('이미 줄 선 묶음 — 겹친 일만 빼고, 덮어쓴 기록은 원래 테스트로 되돌림 · 다 겹치면 묶음째 뺌', () => {
  const [w, fresh, w2] = ['dddd0001', 'dddd0002', 'dddd0003'].map((id) => src(id, 20));
  ran('q5', 'eeee0001', [w, w2], 10);
  const rooms = [w, fresh, w2, tester('eeee0001', 'done', '⏸ 답 필요 — 문제 1개')];
  const st = board.loadState();
  const A = batch('qa', [w, fresh]), B = batch('qb', [w2]); A.task += '\n\n덧붙인 말';
  st.queue = [A, B]; st.qStarted = { q5: { id: 'eeee0001', at: iso(10) } };
  st.browseJobs = { [w.sessionId]: { qid: 'qa', kind: 'check', b: 1, n: 1, cl: 2, at: iso(1) }, [fresh.sessionId]: { qid: 'qa', kind: 'check', b: 2, n: 1, cl: 2, at: iso(1) }, [w2.sessionId]: { qid: 'qb', kind: 'check', b: 1, n: 1, cl: 1, at: iso(1) } };
  board.saveState(st);
  const s2 = board.browseDupTick(rooms, projects);
  assert.deepEqual(s2.queue.map((q) => [q.qid, q.title]), [['qa', '🤖 AI 테스트 묶음 1개 · 일 dddd0002']]);
  assert.deepEqual(testItems(s2.queue[0].task).map((i) => [i.src, i.b]), [['dddd0002', 2]], '번호는 그대로');
  assert.match(s2.queue[0].task, /끝난 일 1개/); assert.match(s2.queue[0].task, /덧붙인 말$/); assert.match(s2.queue[0].task, /\n<\/board-data>/);
  assert.ok(!s2.queue[0].task.includes(w.id), '끝의 결과표 틀에서도 빠짐'); assert.equal(s2.queue[0].task.split('## 항목 2 | 방 ' + fresh.id + '\n').length, 3, '남은 일은 자료·틀 둘 다');
  assert.equal(s2.browseJobs[fresh.sessionId].cl, 1);
  assert.deepEqual([s2.browseJobs[w.sessionId].qid, s2.browseJobs[w2.sessionId].qid, s2.browseJobs[w2.sessionId].b], ['q5', 'q5', 2]);
  assert.equal(board.browseDupTick(rooms, projects), null, '두 번 하지 않음');
});
