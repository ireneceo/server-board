// 보고 카드 — 앞부분을 말없이 버리지 않는다
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const h = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const src = h.slice(h.indexOf('  function reportText(report)'), h.indexOf('  // 🤖 AI 테스트 묶음 «문제 k개» 보고'));
const { reportText, askLine, askAt } = new Function(src + '; return { reportText, askLine, askAt };')();
const steps = Array.from({ length: 30 }, (_, i) => (i + 1) + '. 안내 ' + (i + 1));

test('펼친 방 칸 — 답할 절 제목이 없어도 첫 줄부터 끝까지', () => {
  const rep = ['⏸ 답 필요 — 키를 넣어 주세요', '', '## 순서', ...steps, '', '**다 했으면 눌러 주실래요?**'].join('\n');
  const t = reportText(rep);
  assert.ok(t.startsWith('⏸ 답 필요 — 키를 넣어 주세요'));
  steps.forEach((s) => assert.ok(t.split('\n').includes(s), s));
  assert.match(t, /^\*\*순서\*\*$/m);
  assert.equal(askLine(rep), '다 했으면 눌러 주실래요?');
  assert.equal(reportText(null), ''); assert.equal(askLine(null), '');
});

test('긴 보고에서 접을 «가운데» 의 끝 — 답할 절 제목, 없으면 끝 14줄', () => {
  assert.equal(askAt(steps), 16);
  assert.equal(askAt(['가', '정할 것', '나']), 1);
  assert.equal(askAt(['가', '나']), 0);
});

test('화면이 보고 끝만 잘라 쓰는 길이 없다', () => {
  assert.ok(!/askPart/.test(h));
  assert.ok(!/보고 끝부분/.test(h));
});

test('접는 단추 — 맡긴 글만 잘린 방은 글자 수를 보이고, 다 보이는 보고에는 단추가 없다', () => {
  const a = h.indexOf('var lrCut = '), b = h.indexOf('put(ls.slice(at)', a);
  assert.ok(a > 0 && b > a);
  const label = new Function('r', 'hid', 'var out = null, K = function (ko) { return ko; }, more = function (t) { out = t; };\n' + h.slice(a, b) + '\nreturn out;');
  assert.equal(label({ cut: { fp: true, lr: false } }, 2800), '⋯ 가운데 2800자 줄임 — 전체 보기');
  assert.equal(label({}, 2800), '⋯ 가운데 2800자 줄임 — 전체 보기');
  assert.equal(label({ cut: { fp: true, lr: false } }, 0), null);
  assert.equal(label({ cut: { fp: false, lr: true } }, 0), '⋯ 가운데 줄임 — 전체 보기');
});
