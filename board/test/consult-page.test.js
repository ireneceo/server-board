// 💬 상의 — 처음엔 끝 부분만, 위로 올리면 더, 글자로 찾기
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadBoard } = require('./sandbox');

const { board, sb } = loadBoard();
test.after(() => sb.cleanup());

test('상의 이전 대화 — 묶음으로 앞쪽 · 찾기', () => {
  const events = [];
  for (let i = 1; i <= 75; i++) events.push({ k: i % 2 ? 'user' : 'say', t: (i === 10 ? '배포 이야기 ' : '말 ') + i, n: i });
  events.push({ k: 'end', n: 76 });
  const c = { events };
  let p = board.consultPage(c, 47, '');
  assert.equal(p.events.length, 30); assert.equal(p.events[0].n, 17); assert.equal(p.events[29].n, 46);
  assert.equal(p.more, 16, '남은 앞쪽 개수');
  assert.ok(p.events.every((e) => e.old), '불러온 말은 지난 말 표시');
  p = board.consultPage(c, 17, '');
  assert.equal(p.events.length, 16); assert.equal(p.more, 0);
  p = board.consultPage(c, null, '배포');
  assert.equal(p.total, 1); assert.equal(p.events[0].n, 10);
  p = board.consultPage(c, null, '말');
  assert.equal(p.total, 74); assert.equal(p.events.length, 30); assert.equal(p.events[29].n, 75, '찾기는 최근 것부터');
  p = board.consultPage(c, null, '');
  assert.equal(p.events[29].n, 75, '«답 끝» 표시는 빠짐'); assert.equal(p.more, 45);
  assert.equal(events[0].old, undefined, '원본은 그대로');
});
