// 끝까지 자동 — 흐름 밖에서 진행된 줄 이어받기: 승인됐는데 아무도 안 맡은 줄 → 처리 일 · 방이 고친 줄 → fixed(배포 뒤 완료 답장)
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadBoard, makeSandbox } = require('./sandbox');

const tmp = makeSandbox(); const projDir = path.join(tmp.root, 'pa'); fs.mkdirSync(projDir, { recursive: true });
const { board, sb } = loadBoard({ projects: [{ key: 'demo', name: 'Demo', dir: projDir, stateFile: 'session-state.md', inquiries: '문의 절', inquiryProbe: { script: 'scripts/none.js', everyMin: 10 } }] });
test.after(() => { sb.cleanup(); tmp.cleanup(); });
const proj = () => board.loadProjects().find((p) => p.key === 'demo');
const items = [
  { ref: 'fb#477', title: 'a', verdict: '개발 필요', basis: '답함(12-15) · 반영중', next: '고쳤음 — 다음 배포 뒤 닫힘', needsOwner: false, queueRef: '' },
  { ref: 'fb#456', title: 'b', verdict: '개발 필요', basis: '답함(12-15) · 진행대기(승인)', next: '개발 대기열 fb#456 에서 고치는 중', needsOwner: false, queueRef: 'fb#456' },
  { ref: 'fb#1', title: 'c', verdict: '결정 필요', basis: '', next: '관리자 화면에서 정하기', needsOwner: true, queueRef: '' },
];
const setup = (level) => { const st = board.loadState(); st.queue = []; st.inqFlow = {}; st.inqRefs = {}; st.inqAuto = { demo: level }; st.inquiries = { demo: { project: 'demo', checkedAt: new Date().toISOString(), items: JSON.parse(JSON.stringify(items)) } }; return st; };

test('단계 3 아니면 아무것도 안 함', () => {
  const st = setup(2); const r = board.inqAdopt(st, proj());
  assert.deepEqual(r, { queued: [], fixed: [] }); assert.equal(st.queue.length, 0);
});
test('승인된 줄은 처리 일로 · 고친 줄은 fixed · 판단만 있는 줄은 그대로 · 두 번 안 넣음', () => {
  const st = setup(3); const r = board.inqAdopt(st, proj());
  assert.deepEqual(r.queued, ['fb#456']); assert.deepEqual(r.fixed, ['fb#477']);
  assert.equal(st.queue.length, 1); assert.equal(st.queue[0].ref, 'fb#456'); assert.ok(st.queue[0].inqFlow);
  assert.match(st.queue[0].task, /skipped» 로 끝내지 않는다/, '이어받은 일은 «이미 답함 → skipped» 로 끝나지 않게');
  assert.equal(st.inqFlow['demo|fb#477'].stage, 'fixed'); assert.ok(st.inqFlow['demo|fb#477'].fixedAt);
  const again = board.inqAdopt(st, proj());
  assert.deepEqual(again, { queued: [], fixed: [] }, '같은 줄 두 번 안 넣음'); assert.equal(st.queue.length, 1);
});
test('fixed 로 이어받은 줄 — 그 뒤 운영 배포가 지나야 완료 답장 일', () => {
  const st = setup(3); board.inqAdopt(st, proj());
  st.prodSeen = { demo: { at: new Date(Date.now() - 3600e3).toISOString() } };
  assert.deepEqual(board.inqDonePass(st, proj()), [], '이어받기 전 배포로는 안 감');
  st.prodSeen = { demo: { at: new Date(Date.now() + 1000).toISOString() } };
  assert.deepEqual(board.inqDonePass(st, proj()), ['fb#477']);
  assert.ok(st.queue.some((q) => q.inqDone && /fb#477/.test(q.ref)));
});
test('skipped·done 이 된 줄은 다시 안 받음(완료 답 두 통 막기)', () => {
  const st = setup(3); board.inqAdopt(st, proj());
  st.inqFlow['demo|fb#477'].stage = 'skipped'; st.inqFlow['demo|fb#456'].stage = 'skipped'; st.queue = [];
  assert.deepEqual(board.inqAdopt(st, proj()), { queued: [], fixed: [] });
  st.inqFlow['demo|fb#456'].stage = 'withdrawn';
  assert.deepEqual(board.inqAdopt(st, proj()).queued, ['fb#456'], '자동을 껐다 켠 줄(withdrawn)은 다시 후보');
});
test('AI 방이 완료·안내 답변 보내고 닫은 문의는 다음 목록 확인 전에도 «열린» 목록에서 바로 빠짐', () => {
  const st = setup(3); const since = Date.parse(st.inquiries.demo.checkedAt);
  st.inqFlow = { 'demo|fb#477': { project: 'demo', ref: 'fb#477', stage: 'done', at: new Date(since + 1000).toISOString(), closedAt: new Date(since + 1000).toISOString() },
    'demo|fb#456': { project: 'demo', ref: 'fb#456', stage: 'fixed', at: new Date(since + 1000).toISOString() },
    'demo|fb#1': { project: 'demo', ref: 'fb#1', stage: 'guided-closed', at: new Date(since - 1000).toISOString(), closedAt: new Date(since - 1000).toISOString() } };
  const open = board.inqOpenItems(st, 'demo').map((x) => x.ref);
  assert.deepEqual(open, ['fb#456', 'fb#1'], '닫은 뒤 목록(fb#477)만 뺌 · 고침(배포 기다림)은 그대로 · 닫은 뒤에 다시 올라온 목록(fb#1 — 고객 새 글)은 그대로');
});
