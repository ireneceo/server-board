'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadBoard } = require('./sandbox');
const { board, sb } = loadBoard({});
test.after(() => sb.cleanup());

test('원본 서버만 쓰는 도구는 안 세고, 공개판에 들어가는 파일은 셈', () => {
  for (const f of ['bin/collab-guard', 'bin/collab-guard.test.sh', 'bin/room-phases', 'kit/RELEASE.md', 'kit/export-public.sh', 'kit/share/MESSAGE.md', 'session-state.md']) assert.equal(board.pubPathMatch(f), false, f);
  for (const f of ['board/server.js', 'board/account.js', 'board/runner/dev-chrome.sh', 'board/test/rooms.test.js', 'bin/mem-slot', 'bin/browse', 'kit/verify.sh', 'public/README.md', 'morning-check.sh']) assert.equal(board.pubPathMatch(f), true, f);
});

test('묶기 도구가 복사하는 파일을 모두 셈(원본 저장소에서만)', (t) => {
  const exp = path.join(__dirname, '..', '..', 'kit', 'export-public.sh');
  if (!fs.existsSync(exp)) return t.skip('묶기 도구 없음 — 공개판·설치본');
  const lines = fs.readFileSync(exp, 'utf8').split('\n').filter((l) => /\bcp /.test(l)).join('\n');
  const files = [...new Set([...lines.matchAll(/"\$SRC\/([^"*$]+[^"*$/.])"/g)].map((m) => m[1]))];
  assert.ok(files.length > 40, '복사 줄을 읽음: ' + files.length);
  assert.deepEqual(files.filter((f) => !board.pubPathMatch(f)), []);
  const bins = files.filter((f) => f.startsWith('bin/'));
  const root = path.join(__dirname, '..', '..');
  assert.deepEqual(fs.readdirSync(path.join(root, 'bin')).map((f) => 'bin/' + f).filter((f) => board.pubPathMatch(f)).sort(), bins.sort(), 'bin/ 은 복사하는 것만');
});
