// 맨 위 노란 칸 — «진행 중» 은 지금 일하는 방만, 차례를 기다리는 방은 따로 센다
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const src = (html.match(/ {2}function goingSplit\(rooms\) \{[\s\S]*?\n {2}\}\n/) || [''])[0];
const goingSplit = new Function(src + '; return goingSplit;')();
const room = (name, code, reply) => ({ name, status: { code }, pendingReply: reply ? { qid: name } : null });
const names = (l) => l.map((r) => r.name).join(',');

test('일하는 방·기다리는 방을 따로 세고, 한 방은 한쪽에만', () => {
  const g = goingSplit([room('a', 'working'), room('b', 'off', true), room('c', 'working', true), room('d', 'stuck'), room('e', 'done', true), room('f', 'waiting'), room('g', 'off')]);
  assert.equal(names(g.run), 'a,c,d');
  assert.equal(names(g.wait), 'b,e');
});
