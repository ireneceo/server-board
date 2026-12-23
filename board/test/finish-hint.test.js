// 🟠 줄에 «무엇을 하면 되는지» — 그 자리에 있는 단추 이름으로
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const h = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const from = h.indexOf('  function fmHint('), src = h.slice(from, h.indexOf('\n  }\n', from) + 4);
const make = (K) => new Function('K', src + '; return fmHint;')(K);

test('끝난 방·완료 목록마다 다음에 할 일 · 표지 없거나 일하는 중이면 안 보임', () => {
  const f = make((k) => k);
  assert.match(f({ diff: 'x' }, 'room'), /오류 알림이 아니에요.*«✓ 완료 처리»/);
  assert.match(f({ left: 'x' }, 'room'), /«✓ 완료 처리».*남은 일 해 줘/);
  assert.match(f({ diff: 'x' }, 'done'), /할 것 없어요.*«다시 꺼내기»/);
  assert.match(f({ left: 'x' }, 'done'), /마저 시키려면/);
  assert.equal(f({ diff: 'x' }, ''), ''); assert.equal(f({}, 'room'), ''); assert.equal(f(null, 'done'), '');
  assert.ok(!/[가-힣]/.test(['room', 'done'].map((a) => make((k, e) => e)({ diff: 'x' }, a) + make((k, e) => e)({ left: 'x' }, a)).join('')));
});

test('안내에 쓴 단추 이름이 화면에 실제로 있다', () => {
  assert.ok(h.includes("K('✓ 완료 처리', '✓ Mark done')")); assert.ok(h.includes("K('다시 꺼내기', 'Bring back')"));
});
