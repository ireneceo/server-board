// 화면 밝기(자동·밝게·어둡게) 색 이름표 — 기준 docs/DESIGN_GUIDE.md
// ① 어두운 묶음 두 곳(기기 자동 · ⚙ «어둡게»)이 같은 값 ② 어두운 묶음 이름은 모두 밝은 묶음에도 있음 ③ 색 이름표 밖에 #색·rgba 를 새로 쓰지 않음(맨 위 오류 상자만 예외) ④ 꾸밈 CSS 약속 이름 유지
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const decls = (body) => body.split(';').map((x) => x.replace(/\/\*[\s\S]*?\*\//g, '').trim()).filter((x) => x.startsWith('--') || x.startsWith('color-scheme'));
const names = (d) => d.map((x) => x.split(':')[0].trim());

const light = html.match(/\n  :root \{([\s\S]*?)\n  \}/)[1];
const autoDark = html.match(/@media \(prefers-color-scheme: dark\) \{ :root:not\(\[data-theme="light"\]\) \{([\s\S]*?)\} \}/)[1];
const manDark = html.match(/\n  :root\[data-theme="dark"\] \{([\s\S]*?)\n  \}/)[1];

test('어두운 묶음 두 곳이 똑같다', () => {
  assert.deepEqual(decls(autoDark), decls(manDark));
});

test('어두운 이름표는 모두 밝은 묶음에도 있다', () => {
  const L = new Set(names(decls(light)));
  for (const n of names(decls(autoDark))) assert.ok(L.has(n), n + ' 가 밝은 묶음에 없음');
});

test('꾸밈 CSS 약속 이름(custom.example.css)이 그대로 있다', () => {
  const ex = fs.readFileSync(path.join(__dirname, '..', 'custom.example.css'), 'utf8');
  const L = new Set(names(decls(light)));
  for (const m of ex.matchAll(/(--[a-z0-9-]+):/g)) assert.ok(L.has(m[1]), m[1] + ' 이름이 사라짐');
});

test('색 이름표 밖에 #색·rgba 를 쓰지 않는다(맨 위 오류 상자 제외)', () => {
  const end = html.indexOf(':root[data-theme="dark"]');
  const rest = html.slice(html.indexOf('\n  }', end));
  const hits = (rest.match(/[^&\w](#[0-9A-Fa-f]{6}|#[0-9A-Fa-f]{3})\b(?![\w-])|rgba?\(/g) || []).filter((h) => !/fb#|#4\d\d/.test(h));
  assert.deepEqual(hits, []);
});

test('화면 밝기 고르기 — 그리기 전에 붙이고, ⚙ 설정에 칸이 있다', () => {
  assert.match(html, /localStorage\.getItem\('board\.theme'\)[^<]*setAttribute\('data-theme'/);
  assert.match(html, /<select id="l-theme">/);
});
