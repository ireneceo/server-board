'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const h = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const cut = (a, b) => { const i = h.indexOf(a), j = h.indexOf(b, i); assert.ok(i > 0 && j > i, a); return h.slice(i, j); };
const src = cut('  var roomFull = {};', '  // 커서가 있던 입력칸(data-draft)');

const node = (text) => ({ textContent: text, at: {}, setAttribute(k, v) { this.at[k] = v; }, getAttribute(k) { return k in this.at ? this.at[k] : null; }, removeAttribute(k) { delete this.at[k]; } });
const LONG = '보고 '.repeat(500), ASK = '시킨 일 '.repeat(200);
async function run({ typing, value = '', th = 'T1' }) {
  const room = { id: 'aaaaaaaa', th: 'T1', cut: { fp: true, lr: true }, firstPrompt: '[할 일]\n앞…', lastReport: '앞 200자…', links: [] };
  const nodes = [], calls = { render: 0, scroll: 0 };
  const area = { value, getBoundingClientRect: () => ({ top: nodes.some((n) => n.textContent.length > 100) ? 460 : 300 }) };
  const document = { activeElement: area, querySelectorAll: () => nodes.filter((n) => 'data-rt' in n.at) };
  const fetch = async () => ({ json: async () => ({ ok: true, th, firstPrompt: '[할 일]\n' + ASK, lastReport: LONG, links: [] }) });
  const f = new Function('last', 'typing', 'renderAgain', 'fetch', 'document', 'window', 'askedOf', 'simple', src + '; return { needRoomFull, roomTextTag };')(
    { rooms: [room] }, () => typing, () => { calls.render++; }, fetch, document, { scrollBy: (x, y) => { calls.scroll += y; } }, (s) => s.split('[할 일]\n')[1] || '', String);
  const rep = f.roomTextTag(node(room.lastReport), room, 'lr'), asked = f.roomTextTag(node('앞…'), room, 'asked');
  const other = f.roomTextTag(node('다른 방'), { id: 'bbbbbbbb', cut: { lr: true } }, 'lr');
  nodes.push(rep, asked, other);
  f.needRoomFull(room);
  await new Promise((r) => setTimeout(r, 10));
  return { room, rep, asked, other, area, calls };
}

test('입력칸에 커서가 있어도 보고·시킨 글이 전문으로 바뀐다 — 다시 그리지 않고, 다른 방 글은 그대로', async () => {
  const x = await run({ typing: true });
  assert.equal(x.rep.textContent, LONG); assert.equal(x.asked.textContent, ASK.trim());
  assert.equal(x.other.textContent, '다른 방');
  assert.equal(x.calls.render, 0); assert.equal(x.calls.scroll, 0);
  assert.equal(x.room.cut, undefined, '다음에 그릴 때도 전문');
});
test('쓰던 글은 그대로 · 위 글이 길어진 만큼 화면을 내려 칸이 제자리', async () => {
  const x = await run({ typing: true, value: '쓰던 글' });
  assert.equal(x.area.value, '쓰던 글'); assert.equal(x.rep.textContent, LONG); assert.equal(x.calls.scroll, 160);
});
test('그 사이 방이 바뀌어 지문이 달라도 쓰는 중이면 받은 글을 보인다', async () => {
  const x = await run({ typing: true, th: 'T2' });
  assert.equal(x.rep.textContent, LONG); assert.ok(x.room.cut, '옛 자료에는 끼우지 않음');
});
test('쓰는 중이 아니면 예전처럼 다시 그린다', async () => {
  const x = await run({ typing: false });
  assert.equal(x.calls.render, 1); assert.equal(x.rep.textContent, '앞 200자…');
});
test('미리보기를 보여 주는 칸은 모두 표시가 붙는다', () => {
  assert.match(cut('  function srchRoomDetail(', '  function searchBox('), /askedBox\([^;]*, true, r\)[\s\S]*roomTextTag\(el\('div', 'srch-rep', r\.lastReport/);
  assert.match(h, /askedBox\('r:' \+ key\(r\), askedOf\(r\.firstPrompt\), false, r\)/);
  assert.match(h, /r\.firstPrompt, [^;]*roomTextTag\(n, r, 'fp'\)/);
  assert.match(h, /r\.lastReport, [^;]*roomTextTag\(n, r, 'lr'\)/);
});
test('방 줄을 눌러 열면 바로 전문을 부른다', () => {
  assert.match(cut("      open[key(r)] = !open[key(r)];", '    row.appendChild(btn);'), /if \(open\[key\(r\)\]\) needRoomFull\(r\)/);
});
