// 대화 말풍선 — 사람이 쓴 말만 보임
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const A = require('../asked');
const { loadBoard } = require('./sandbox');
const { board, sb } = loadBoard();
test.after(() => sb.cleanup());
const say = '내가 쓴 글이야\n\n둘째 줄 (괄호) — 그대로';
const att = () => '\n\n' + board.attachText([{ file: '/x/.claude/attach-tmp/a1-IMG_3230.jpeg', name: 'IMG_3230.jpeg', size: 177000 }, { file: '/x/a2-b (1).pdf', name: 'b (1).pdf', size: 9 }]);
const head = () => String(typeof board.taskHeader === 'function' ? board.taskHeader({ key: 'server', name: 'Server', dir: sb.root }) : board.taskHeader);

test('처음 맡긴 일 — 실제 머리글·선검사·첨부 설명 없이 쓴 글만', () => {
  const h = head(); assert.match(h, /\[할 일\]\s*$/);
  const s = A.spoken(h + '[시작 전 선검사] 필요함 — 까닭\n' + say + att());
  assert.equal(s.t, say + '\n\n📎 IMG_3230.jpeg · b (1).pdf');
});
test('답·남긴 말·끼어든 말·허락 창 답 — 실제 머리글', () => {
  for (const k of ['REPLY_HEADER', 'NOTE_HEADER', 'NOW_HEADER', 'DENY_HEADER']) assert.equal(A.spoken(board[k] + say).t, say, k);
  assert.equal(A.spoken(board.NOTE_HEADER + '하나\n\n— 이어서 __OWNER__ 가 덧붙인 말 (09:12) —\n둘').t, '하나\n\n둘');
  const r = A.spoken(board.REPLY_HEADER + '올린 질문(색 (둘) 고르기)에 대한 __OWNER__ 답 (질문 ask1): 파랑\n해 줘\n\n(이 답은 «색» 에만 해당한다. 이 방의 다른 일·다른 질문이나 다른 방에는 쓰지 않는다.)');
  assert.deepEqual([r.t, r.re], ['파랑\n해 줘', '색 (둘) 고르기']);
  assert.equal(A.spoken(board.REPLY_HEADER + '[팀원 민지 의 말 — 최종 컨펌자(__OWNER__) 말 아님] 이거 바꿔요').t, '이거 바꿔요');
  assert.equal(A.spoken('[상황판 — __OWNER__ 가 맡긴 일을 했어요]\n할 일: ㄱ\n__OWNER__ 메모: 넣었어요\n\n이어서 할 일: ㄴ').t, '넣었어요');
});
test('상황판이 쓴 글·단추만 누름은 사람 말이 아님 · 터미널에서 친 말은 그대로', () => {
  assert.ok(A.spoken('[상황판 재개] __OWNER__ 가 다시 시작했어. x').board);
  assert.ok(A.spoken('[상황판 — __OWNER__ 가 맡긴 일을 했어요]\n할 일: ㄱ\n__OWNER__ 메모: (없음 — «했어요» 만 누름)\n\n이어서 할 일: ㄴ').board);
  assert.ok(A.spoken(head() + '[상황판 — 🤖 AI 테스트] 눌렀어요\n지시').board);
  assert.equal(A.spoken('[상황판 그림] 아닌 말'.slice(5)), null); assert.equal(A.spoken(say), null);
});
test('서버 글 속 자리 표시가 바뀌지 않았는지', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  for (const x of ["가 적은 것: '", "메모: '", '\\n\\n이어서 할 일: ', '\\n\\n«이어서 할 일(then)»', '\\n\\n상황판은 이 카드를', '\\n\\n할 것: 질문이면', "'먼저 처음 요청과", '가 덧붙인 말 (', '오류는 5초 뒤 다시.']) assert.ok(src.includes(x), x);
});
test('화면으로 가는 말풍선 — 긴 머리글에 밀려 잘리지 않음 · 남긴 말도 «__OWNER__» · 판정용 글은 그대로', () => {
  const f = path.join(sb.root, 'sp.jsonl'), long = '가'.repeat(7000) + '끝';
  const u = (t) => JSON.stringify({ type: 'user', timestamp: new Date().toISOString(), message: { role: 'user', content: t } });
  fs.writeFileSync(f, [head() + long, board.NOTE_HEADER + say, '[상황판 재개] 이어서', '터미널 말'].map(u).join('\n') + '\n');
  const raw = board.readMessages(f), out = board.withAuthors(raw, 'dddd4444');
  assert.equal(out[0].text, long); assert.equal(out[0].who, 'owner'); assert.ok(out[0].full.includes('[할 일]'));
  assert.equal(out[1].who, 'owner'); assert.equal(out[1].text, say); assert.ok(out[1].name);
  assert.equal(out[2].who, 'system'); assert.equal(out[2].full, undefined); assert.equal(out[3].text, '터미널 말');
  assert.equal(raw[1].who, 'system'); assert.match(raw[0].text, /^\[상황판에서/); assert.ok(out.every((m) => !m.sp && !m.raw));
});
