// 들어온 문의 먼저
//   문의 일은 정해 둔 일 다음·보통 새 일 앞(넣은 순) · 기본 켬 · 솔루션마다 끔 · 끄면 예전 순서(크기순) · 스위치는 주인만
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { loadBoard } = require('./sandbox');

const { board, sb } = loadBoard();
test.after(() => sb.cleanup());

const t0 = Date.parse('2026-12-15T00:00:00Z');
const at = (min) => new Date(t0 + min * 60e3).toISOString();
const LONG = '긴 문의 처리 설명 '.repeat(80);   // 600자 넘음 → 크기 «큼»
const list = () => [
  { qid: 'small', project: 'demo', task: '버튼 문구 오타', createdAt: at(1) },
  { qid: 'flow', project: 'demo', task: LONG, inqFlow: true, ref: 'fb#10', createdAt: at(5) },
  { qid: 'imp', project: 'demo', task: LONG, ref: 'landing#2', createdAt: at(3) },
  { qid: 'big', project: 'demo', task: '새 기능 설계 ' + LONG, createdAt: at(0) },
  { qid: 'reply', project: 'demo', task: LONG, ref: 'reply:fb#9:abc', createdAt: at(4) },
  { qid: 'pinned', project: 'demo', task: '답 이어서', note: true, createdAt: at(6) },
  { qid: 'done', project: 'demo', task: LONG, inqDone: true, ref: 'done:fb#1', createdAt: at(2) },
  { qid: 'other', project: 'demo', task: '보통 일', ref: '설명 이름 #3', createdAt: at(1) },
];
const ids = (st) => board.queueOrder(list(), [], t0 + 3600e3, st).map((q) => q.qid);

test('문의 일 알아보기', () => {
  for (const r of ['fb#1', 'landing#2', 'fb#473+12', 'reply:fb#1:ab', 'look:fb#2', 'done:fb#1,fb#2']) assert.ok(board.inqItem({ ref: r }), r);
  assert.ok(board.inqItem({ inqFlow: true })); assert.ok(board.inqItem({ inqDone: true }));
  for (const r of ['', 'audit:x', 'publish:0.6.63', 'browsecheck:abc', '카드 정리 요청', 'workapp-fbtriage-3', '설명 이름 #3', 'testfail:x']) assert.ok(!board.inqItem({ ref: r }), r);
});

test('기본 켬 — 문의(넣은 순)가 «답 이어서» 보다도 먼저, 그다음 보통 일(금방 먼저)', () => {
  assert.equal(board.inqFirstOn({}, 'demo'), true);
  const o = ids({});
  assert.deepEqual(o.slice(0, 5), ['done', 'imp', 'reply', 'flow', 'pinned']);
  assert.equal(o[5], 'small', '보통 일은 그 뒤 크기순');
  assert.equal(o[o.length - 1], 'big');
});

test('점검·배포 고치기·«우선 실행» 은 문의보다 앞 · 답 이어서(resume)는 뒤', () => {
  const l = list().concat([
    { qid: 'resume', project: 'demo', task: '답 이어서', resumeSessionId: 'x', createdAt: at(0) },
    { qid: 'gate', project: 'demo', task: '/개발완료', gate: 'check', createdAt: at(9) },
    { qid: 'fix', project: 'demo', task: '배포 실패 고치기', deployFix: true, front: true, createdAt: at(8) },
    { qid: 'prio', project: 'demo', task: '급한 일', priority: true, createdAt: at(7) },
  ]);
  const o = board.queueOrder(l, [], t0 + 3600e3, {}).map((q) => q.qid);
  assert.deepEqual(o.slice(0, 9), ['gate', 'fix', 'prio', 'done', 'imp', 'reply', 'flow', 'pinned', 'resume']);
  // 문의가 없으면 예전 그대로(정해 둔 일 먼저)
  const o2 = board.queueOrder(l.filter((q) => !board.inqItem(q)), [], t0 + 3600e3, {}).map((q) => q.qid);
  assert.deepEqual(o2.slice(0, 5), ['gate', 'fix', 'pinned', 'resume', 'prio']);
});

test('끄면 예전 순서 — 긴 문의는 크기 «큼» 으로 뒤', () => {
  const st = { inqFirstOff: { demo: at(0) } };
  assert.equal(board.inqFirstOn(st, 'demo'), false);
  const o = ids(st);
  assert.equal(o[0], 'pinned'); assert.equal(o[1], 'small');
  assert.ok(o.indexOf('flow') > o.indexOf('other'), '문의가 보통 일 뒤');
  // 다른 솔루션 설정은 영향 없음
  assert.equal(board.inqFirstOn(st, 'workapp'), true);
});

test('스위치 — 주인만 · 켜고 끄기 · 상황판 자료에 first', async () => {
  await new Promise((r) => board.server.listen(0, '127.0.0.1', r));
  const port = board.server.address().port;
  const call = (b, sock) => new Promise((ok, no) => {
    const pr = http.request({ host: '127.0.0.1', port, path: '/api/inquiries/first', method: 'POST', agent: false, headers: { 'x-test-sock': sock, host: 'localhost:8800', origin: 'http://localhost:8800', 'content-type': 'application/json' } }, (r) => { let d = ''; r.on('data', (c) => d += c); r.on('end', () => ok({ code: r.statusCode, j: JSON.parse(d || '{}') })); });
    pr.on('error', no); pr.end(JSON.stringify(b));
  });
  try {
    const key = board.loadProjects()[0].key;
    assert.notEqual((await call({ project: key, on: false }, 'agent')).code, 200, '작업방은 못 바꿈');
    assert.equal((await call({ project: key, on: 'no' }, 'terminal')).code, 400);
    assert.equal((await call({ project: 'nope', on: false }, 'terminal')).code, 400);
    let r = await call({ project: key, on: false }, 'terminal'); assert.equal(r.code, 200, JSON.stringify(r.j));
    assert.equal(board.inqFirstOn(board.loadState(), key), false);
    r = await call({ project: key, on: true }, 'terminal'); assert.equal(r.code, 200);
    assert.equal(board.inqFirstOn(board.loadState(), key), true);
    assert.ok(!(board.loadState().inqFirstOff || {})[key], '켬 = 기본값으로 되돌림(칸 지움)');
  } finally { await new Promise((r) => board.server.close(r)); }
});
