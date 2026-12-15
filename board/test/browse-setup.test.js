'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadBoard } = require('./sandbox');

const { board, sb } = loadBoard({});
test.after(() => sb.cleanup());
const pw = path.join(sb.root, 'tools', 'browse', 'node_modules');
const chrome = path.join(sb.home, '.cache', 'ms-playwright');
const kitBin = path.join(sb.root, 'kit', 'bin');

test('도구 없음 → 옛 판 안내 · kit/bin/browse(공개판 자리)만 있어도 찾음 · 단계별 안내 · 다 있으면 켜짐', () => {
  assert.equal(board.browseState(), 'nobin');
  const v0 = board.browseSetupView();
  assert.equal(v0.why, 'nobin'); assert.match(v0.cmd, /kit\/browse-install\.sh$/);
  fs.mkdirSync(kitBin, { recursive: true });
  fs.writeFileSync(path.join(kitBin, 'browse'), '#!/bin/sh\n', { mode: 0o755 });
  fs.renameSync(pw, pw + '.x');
  fs.mkdirSync(path.join(sb.root, 'kit', 'tools', 'browse'), { recursive: true });
  assert.equal(board.browseState(), 'nopw', 'kit/bin/browse 를 찾고 kit/tools/browse 에 playwright-core 없음');
  fs.mkdirSync(path.join(sb.root, 'kit', 'tools', 'browse', 'node_modules', 'playwright-core'), { recursive: true });
  fs.writeFileSync(path.join(sb.root, 'kit', 'tools', 'browse', 'node_modules', 'playwright-core', 'package.json'), '{}');
  fs.rmSync(chrome, { recursive: true, force: true });
  assert.equal(board.browseState(), 'nochrome');
  assert.match(board.browseSetupView().cmd, /^bash .*kit\/browse-install\.sh$/);
  fs.mkdirSync(path.join(chrome, 'chromium-1'), { recursive: true });
  assert.equal(board.browseState(), 'on');
  assert.equal(board.browseSetupView(), null);
  assert.equal(board.browseOn(), true);
});
