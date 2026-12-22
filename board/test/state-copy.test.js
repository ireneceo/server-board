'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadBoard } = require('./sandbox');
const { board, sb } = loadBoard();
const F = path.join((sb || board.sb).dir, 'state.json');

test('사본은 서로 떨어져 있고 저장은 전부 남는다', () => {
  const raw = { completed: { a: { id: 'x', report: 'r' } }, queue: [{ qid: 'q1' }], setup: { doneAt: 'z' }, manual: null, n: 3, extra: { deep: [1, { k: 2 }] } };
  fs.writeFileSync(F, JSON.stringify(raw));
  const a = board.loadState(), b = board.loadState();
  a.completed.a.report = 'changed'; a.extra.deep[1].k = 9; a.queue = []; delete a.n;
  assert.equal(b.completed.a.report, 'r'); assert.equal(b.extra.deep[1].k, 2); assert.equal(b.queue.length, 1); assert.equal(b.n, 3);
  assert.equal(board.loadState().completed.a.report, 'r');
  assert.equal(a.completed.a.report, 'changed');   // 두 번째로 만져도 같은 사본
  assert.deepEqual(a.asks, {});
  board.saveState(a);
  const d = JSON.parse(fs.readFileSync(F, 'utf8'));
  assert.equal(d.completed.a.report, 'changed'); assert.equal(d.extra.deep[1].k, 9); assert.deepEqual(d.queue, []); assert.ok(!('n' in d)); assert.equal(d.manual, null); assert.deepEqual(d.setup, { doneAt: 'z' });
  assert.equal(b.completed.a.report, 'r');   // 저장 뒤에도 먼저 뜬 사본은 그때 그대로
});

test('저장한 파일은 통째로 쓴 것과 글자까지 같고, 기억해 둔 공유본은 파일을 다시 읽은 것과 같다', () => {
  let seed = 7; const rnd = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  const raw = { n: 1, nul: null, arr: [1, { a: 2 }], completed: {}, queue: [], setup: { doneAt: 'z' }, a: { x: { y: 1 } }, b: { p: [1, 2] }, c: {} };
  for (let i = 0; i < 40; i++) raw.completed['k' + i] = { id: 'r' + i, report: '글 "따옴표"\n' + i };
  fs.writeFileSync(F, JSON.stringify(raw)); let model = JSON.parse(JSON.stringify(board.loadState()));
  for (let i = 0; i < 300; i++) {
    const st = board.loadState(), stale = board.loadState();
    const both = (fn) => { fn(st); fn(model); };
    const v = rnd(7), id = 'k' + rnd(60);
    if (v === 0) both((o) => { o.completed[id] = { id, report: 'n' + i }; });
    else if (v === 1) both((o) => { delete o.completed[id]; });
    else if (v === 2) both((o) => { o.a = { x: { y: i } }; });
    else if (v === 3) both((o) => { delete o.c; });
    else if (v === 4) both((o) => { o.c = { u: undefined, d: 1.5 }; o.gone = undefined; });
    else if (v === 5) both((o) => { o.b.p.push(i); if (o.b.p.length > 9) o.b.p.length = 0; });
    else void st.arr;   // 만지기만
    const want = JSON.stringify(model, null, 2);
    board.saveState(st);
    assert.equal(fs.readFileSync(F, 'utf8'), want);
    model = JSON.parse(want);
    st.a.x.y = 'after'; st.completed.zz = 1;   // 저장 뒤 부른 쪽이 더 고쳐도
    assert.deepEqual(board.peekState(), model);
    assert.equal(JSON.stringify(board.peekState(), null, 2), want);
    assert.ok(!('zz' in stale.completed));
  }
  // 다른 프로그램이 파일을 바꾸면 기억해 둔 것을 쓰지 않는다
  fs.writeFileSync(F + '.x', JSON.stringify({ other: 1 })); fs.renameSync(F + '.x', F);
  assert.equal(board.peekState().other, 1);
});
