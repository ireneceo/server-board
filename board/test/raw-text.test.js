'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const h = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
// 자르는 기준은 코드 줄로 — 주석은 공개판에서 빠져 시험이 깨짐
const cut = (a, b) => { const i = h.indexOf(a), j = h.indexOf(b, i); assert.ok(i > 0 && j > i, a); return h.slice(i, j); };
const T = '■ 지금\n✅ 됨  ⚠️ 주의 🚀 📱 🔔 → 끝 🗑';

// 화면 흉내 — 칸 하나(부모들의 closest 만)
class Node { constructor(raw) { this.nodeType = 1; this.nodeName = 'DIV'; this.at = {}; this.up = raw; this.kids = []; }
  setAttribute(k, v) { this.at[k] = v; } getAttribute(k) { return k in this.at ? this.at[k] : null; }
  closest(q) { return q.split(',').includes('[data-raw]') && ('data-raw' in this.at || this.up) ? this : null; }
  set textContent(t) { this.kids = [{ nodeType: 3, nodeValue: t, parentNode: this }]; } get textContent() { return this.kids.map((k) => k.nodeValue || '').join(''); }
  replaceChild(f) { this.kids = f.kids; } appendChild(c) { this.kids.push(c); } }
const document = { createDocumentFragment: () => new Node(), createTextNode: (t) => ({ nodeType: 3, nodeValue: t }),
  createTreeWalker: (root, _w, f) => { const l = root.kids.filter((n) => n.nodeType === 3 && f.acceptNode(n) === 1); return { nextNode: () => l.shift() || null }; } };
const { iconize, simple, rawText } = new Function('document', 'NodeFilter', 'icon',
  cut('  var SIMPLE = {', '  var IC = {') + cut('  var GLYPH = {', '  var ICON_TPL = {}') + cut('  function iconizeText(n)', '  function plain(') + cut('  function rawText(', '  function fmt(')
  + '; return { iconize, simple, rawText };')(document, { SHOW_TEXT: 4, FILTER_ACCEPT: 1, FILTER_REJECT: 2 }, () => ({ nodeType: 1 }));

test('원문 칸은 글자 그대로 — 칸째·글자째·감싼 칸 안 어느 길로 와도 · 보통 칸은 예전처럼 아이콘', () => {
  const r = rawText(new Node(), T); iconize(r); iconize(r.kids[0]); assert.equal(r.textContent, T);
  r.textContent = T + T; iconize(r.kids[0]); assert.equal(r.textContent, T + T, '전문을 나중에 넣어도');
  const inner = new Node(true); inner.textContent = T; iconize(inner); assert.equal(inner.textContent, T);
  for (const by of [(n) => iconize(n), (n) => iconize(n.kids[0])]) { const n = new Node(); n.textContent = simple(T); by(n); assert.ok(!n.textContent.includes('■')); assert.ok(n.kids.length > 1); }
});

test('원문을 보이는 칸은 모두 rawText 로', () => {
  const said = cut('  function saidFold(', '  function titleSaid('); assert.match(said, /rawText\(t, full \|\| saidFull\[id\]/); assert.ok(!/simple\(/.test(said));
  assert.match(cut('  function askedBox(', '  var DEV_SSH = '), /rawText\(el\('div', 'srch-rep'\), text\)/);
  assert.match(h, /rawText\(el\('span', 'said'\), o\.said\.t/); assert.match(h, /rawText\(n, r\.firstPrompt \|\| n\.textContent\)/); assert.match(h, /rawText\(body, x\.task\)/);
  assert.ok(!/el\('div', 'srch-rep', x\.task\)/.test(h)); assert.equal(h.split("m.who === 'owner' ? rawText(").length, 3); assert.match(h, /rawText\(el\('div', 'body'\), m\.full\)/);
  assert.match(cut('  function putRoomFull(', '  function focusKey('), /getAttribute\('data-raw'\) !== null \? t : simple\(t\)/);
});
