'use strict';
// 작업방 대화 보기 — 큰 명령 결과로 파일 끝이 다 차도 앞쪽 대화가 남는지 · 늘어난 끝만 이어 읽어도 처음부터 읽은 것과 같은지
//
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadBoard } = require('./sandbox');
const { board, sb } = loadBoard();

const u = (t, i) => JSON.stringify({ type: 'user', timestamp: new Date(Date.UTC(2026, 10, 30, 0, i)).toISOString(), message: { role: 'user', content: t } });
const a = (t, i) => JSON.stringify({ type: 'assistant', timestamp: new Date(Date.UTC(2026, 10, 30, 0, i, 30)).toISOString(), message: { role: 'assistant', content: [{ type: 'text', text: t }] } });
const big = () => JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'x', content: 'z'.repeat(700 * 1024) }] } });

test('큰 명령 결과(6MB)가 끝에 쌓여도 처음 대화부터 다 나온다', () => {
  const f = path.join(sb.root, 'big.jsonl');
  const lines = [];
  for (let i = 0; i < 5; i++) { lines.push(u('질문 ' + i, i)); lines.push(a('답 ' + i, i)); }
  for (let i = 0; i < 9; i++) lines.push(big());
  lines.push(u('마지막 질문', 50)); lines.push(a('마지막 답', 50));
  fs.writeFileSync(f, lines.join('\n') + '\n');
  const m = board.readMessages(f);
  assert.equal(m.length, 12);
  assert.equal(m[0].text, '질문 0');
  assert.equal(m[11].text, '마지막 답');
  // 이어 쓴 끝(반쪽 줄 포함)만 읽어도 같다
  fs.appendFileSync(f, u('새 질문', 60).slice(0, 20));
  assert.equal(board.readMessages(f).length, 12);
  fs.appendFileSync(f, u('새 질문', 60).slice(20) + '\n');
  const m2 = board.readMessages(f);
  assert.equal(m2.length, 13);
  assert.equal(m2[12].text, '새 질문');
});

test('아주 긴 글은 잘렸다고 알린다', () => {
  const f = path.join(sb.root, 'long.jsonl');
  fs.writeFileSync(f, a('가'.repeat(13000), 1) + '\n');
  const m = board.readMessages(f);
  assert.match(m[0].text, /여기까지만|shown up to here/);
});
