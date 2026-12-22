'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const h = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const bodyParts = new Function(h.slice(h.indexOf('  function bodyParts('), h.indexOf('  function askBody(')) + '; return bodyParts;')();
const DW = require('../disk-watch.js');

test('카드 본문 상자에 높이 제한이 없다', () => {
  for (const sel of ['.ask-q', '.need-q > div', '.need-q > .need-cmd']) {
    const at = h.indexOf('\n  ' + sel + ' {'); assert.ok(at > 0, sel);
    assert.ok(!/max-height|overflow:/.test(h.slice(at, h.indexOf('}', at))), sel);
  }
});

test('디스크 알림 — 명령 두 개가 복사 칸으로, 접히지 않는다(한·영)', () => {
  const G = 1073741824, d = { pct: 81.3, avail: 43 * G, size: 232 * G, used: 189 * G, paths: ['/', '/var/lib/mysql'] };
  const big = { list: ['/opt/workapp', '/home/owner', '/opt/studyapp', '/var/www', '/usr/lib'].map((p) => ({ path: p, bytes: 30 * G })), hidden: 88 * G };
  for (const K of [(k) => k, (k, e) => e]) {
    const r = bodyParts(DW.askText(K, d, 'warn', big).question.replace(/\*\*[^*]+\*\*$/, '').trim(), 600);
    assert.equal(r.cut, false);
    assert.deepEqual(r.parts.filter((p) => p.code).map((p) => p.code), ['sudo du -sh /var/lib/mysql; sudo ls /var/lib/mysql | grep -c binlog', 'sudo mysql -e "PURGE BINARY LOGS BEFORE NOW() - INTERVAL 1 DAY"']);
  }
});

test('긴 글은 cut 으로 알리고(«전체 보기» 단추), 명령 가운데서 자르지 않는다', () => {
  const cmd = 'x'.repeat(300), t = '가'.repeat(500) + '\n```bash\n' + cmd + '\n```\n' + '나'.repeat(50);
  const r = bodyParts(t, 600);
  assert.equal(r.cut, true); assert.equal(r.parts[1].code, cmd);
  assert.equal(bodyParts(t, 0).cut, false); assert.equal(bodyParts(t, 0).parts.length, 3);
  assert.deepEqual(bodyParts('짧은 글', 600), { parts: [{ text: '짧은 글' }], cut: false });
  assert.deepEqual(bodyParts('안 닫힘\n```\nls', 600), { parts: [{ text: '안 닫힘\n```\nls' }], cut: false });
});
