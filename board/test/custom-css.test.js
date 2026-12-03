// 사용자 디자인 board/custom/custom.css — 기본 CSS 뒤에 붙음 · 없으면 그대로 · ?nocustom · </style> 탈출 막음 · 자리표(__LANG__) 안 바뀜 · 업데이트 «직접 고침» 에 안 잡힘(.gitignore)
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { loadBoard } = require('./sandbox');

const { board, sb } = loadBoard();
test.after(() => sb.cleanup());
const cdir = path.join(sb.dir, 'custom'), cfile = path.join(cdir, 'custom.css');

test('custom.css 없으면 기본 화면 그대로', () => {
  assert.equal(board.renderIndex().includes('board-custom-css'), false);
});

test('custom.css 있으면 기본 <style> 뒤 </head> 앞에 · 자리표·$ 그대로 · </style> 탈출 막음', () => {
  fs.mkdirSync(cdir, { recursive: true });
  fs.writeFileSync(cfile, ':root { --primary: #ff0000; } /* __LANG__ $& */ </style><script>alert(1)</script>');
  const html = board.renderIndex();
  const at = html.indexOf('<style id="board-custom-css">');
  assert.ok(at > 0);
  assert.ok(at > html.indexOf('</style>'), '기본 CSS 뒤라 이김');
  assert.ok(at < html.indexOf('</head>'));
  const block = html.slice(at, html.indexOf('</head>'));
  assert.ok(block.includes('--primary: #ff0000'));
  assert.ok(block.includes('__LANG__ $&'), '사용자 글은 바꾸지 않음');
  assert.equal((block.match(/<\/style>/g) || []).length, 1, '사용자 글로 <style> 을 닫지 못함');
  assert.equal(html.split('</head>').length, 2);
});

test('?nocustom(plain) 이면 빼고 · 빈 파일·너무 큰 파일은 무시', () => {
  assert.equal(board.renderIndex({ plain: true }).includes('board-custom-css'), false);
  fs.writeFileSync(cfile, '   \n');
  assert.equal(board.renderIndex().includes('board-custom-css'), false);
  fs.writeFileSync(cfile, 'a{}' + ' '.repeat(256 * 1024));
  assert.equal(board.renderIndex().includes('board-custom-css'), false);
});

test('board/custom/ 은 .gitignore — 업데이트의 «직접 고친 파일» 에 안 잡힘(원본·공개판 둘 다 맨 위 .gitignore)', () => {
  const root = path.join(__dirname, '..', '..');
  if (!fs.existsSync(path.join(root, '.gitignore'))) return;
  assert.match(fs.readFileSync(path.join(root, '.gitignore'), 'utf8'), /^board\/custom\/$/m);
  const pub = path.join(root, 'public', '.gitignore');   // 원본 서버에만 있음 — 공개판 .gitignore 의 원본
  if (fs.existsSync(pub)) assert.match(fs.readFileSync(pub, 'utf8'), /^board\/custom\/$/m);
});
