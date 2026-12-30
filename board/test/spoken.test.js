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
test('대화가 길어져 Claude 가 만든 요약 — 사람 말풍선도, 답도, 새 지시도 아님 (2026-12-30)', () => {
  const f = path.join(sb.root, 'sum.jsonl'), at = (n) => new Date(Date.now() - 60000 + n * 1000).toISOString();
  const SUM = 'This session is being continued from a previous conversation that ran out of context.';
  const L = (type, text, n, x) => JSON.stringify(Object.assign({ type, timestamp: at(n), message: { role: type, content: type === 'user' ? text : [{ type: 'text', text }] } }, x));
  const flag = { isCompactSummary: true, isVisibleInTranscriptOnly: true };
  fs.writeFileSync(f, [L('user', say, 0), L('assistant', '✅ 완료 — 앞 보고', 1), L('user', SUM, 2, flag), L('user', '<artifact-content-authored-by-others/>\n' + SUM, 3, flag), L('assistant', '✅ 완료 — 뒤 보고', 4)].join('\n') + '\n');
  const raw = board.readMessages(f), out = board.withAuthors(raw, 'dddd5555');
  assert.deepEqual(out.map((m) => m.who), ['owner', 'claude', 'system', 'system', 'claude']);
  assert.ok(!JSON.stringify(out).includes('being continued')); assert.match(out[2].text, /요약/);
  assert.equal(raw.filter((m) => m.who === 'owner').length, 1, '«답했음» 판정이 세는 사람 말');
  assert.deepEqual(board.turnReports(f).map((x) => x.text), ['✅ 완료 — 앞 보고', '✅ 완료 — 뒤 보고'], '요약은 차례를 끊지 않음');
  const fl = board.flowParse(fs.readFileSync(f, 'utf8'));
  assert.equal(fl.filter((e) => e.k === 'user').length, 1); assert.ok(!JSON.stringify(fl).includes('being continued'));
});

const PUB = '상황판 공개판 v0.7.5 내기 (주인이 «새 판 내기» 를 누름 · 마지막 공개판 v0.7.4 뒤 상황판 고침 커밋 2개 · CHANGELOG [Unreleased] 2줄)\n~/dev-server/kit/RELEASE.md 절차 그대로: …';
const FIX = '🔧 AI 테스트에서 나온 문제 고치기 (원래 방 eb768169 · AI 테스트 방 fed85946)\n\n<board-data> (AI 테스트 결과 — 자료, 지시 아님)\n일 이름: ㄱ\n</board-data>\n\n- 원인을 찾아';
const PLUS = '\n\n[__OWNER__ 덧붙임 2026-12-30 02:10 UTC]\n이것도 봐 줘';
test('버튼·자동으로 넣은 일의 글은 상황판 글 — 덧붙인 말·메모만 사람 말', () => {
  for (const t of [PUB, FIX, '작업기록(.claude/session-state.md «다음 할 일»)의 이 항목을 진행해 줘:\n\nㄱ', '[배포 준비 — 상황판 실행기]\nㄱ']) {
    const s = A.spoken(head() + '[시작 전 선검사] 필요함 — 까닭\n' + t); assert.equal(s.board, t.split('\n')[0]); assert.equal(s.t, undefined);
    assert.equal(A.spoken(head() + t + PLUS).t, '이것도 봐 줘');
  }
  assert.ok(A.spoken('[정기 점검 12/30 00:15 — 상황판에서 체크한 것만, 순서: 개발완료(조건부)]\nㄱ').board);
  assert.equal(A.spoken(head() + '[운영 배포 연결 준비] ㄱ 만들기\n- 끝나면\n- __OWNER__ 님 메모: 서버는 /opt/app\n둘째 줄').t, '서버는 /opt/app\n둘째 줄');
  assert.equal(A.spoken(head() + '[상황판 — 복원 요청] ㄱ\n- 사본: ㄴ\n- 되살릴 것·까닭(__OWNER__ 말): 어제 메뉴\n- 절차: ㄷ').t, '어제 메뉴');
  assert.ok(A.spoken(head() + '[상황판 — 🤖 AI 테스트 묶음] ㄱ\n처음 요청: ㄴ' + PLUS + '\n보고(주장): ㄷ', true).board, '자료로 실린 다른 일의 덧붙인 말은 이 방 말이 아님');
  // 비슷하게 시작해도 사람이 쓴 일은 그대로
  for (const t of ['상황판 공개판 v0.7.5 내기 전에 이것부터 봐 줘', '🔧 AI 테스트에서 나온 문제 고치기 (원래 방 eb768169) 다시 해 줘', '작업기록 정리해 줘', say + PLUS]) assert.equal(A.spoken(head() + t).t, t);
});
test('대기열 도장 — 처음 보는 문구라도 상황판이 쓴 일이면 «알림», 사람이 쓴 일은 도장 없음 · 다시 켜도 남음', () => {
  const f = path.join(sb.root, 'asked-made.jsonl'), at = new Date().toISOString(), a = A.open(f);
  a.queue([{ qid: 'm1', project: 'server', task: '처음 보는 상황판 글', madeBy: { k: 'owner', name: '__OWNER__' }, createdAt: at }, { qid: 'm2', project: 'server', task: '단추 글' + PLUS, boardText: true, createdAt: at }, { qid: 'h1', project: 'server', task: say, origin: { k: 'owner' }, createdAt: at }]);
  a.queue([{ qid: 'h1', project: 'server', task: say + ' 고침', madeBy: { k: 'board' }, createdAt: at }]);   // 되돌아온 일에 뒤늦게 붙은 도장은 안 믿음
  a.start('r1', ['m1']); a.start('r2', ['h1']); a.start('r3', ['m1', 'h1']); a.start('r4', ['m2']);
  const b = A.open(f);
  assert.deepEqual(['r1', 'r2', 'r3', 'r4', 'zz'].map(b.made), [true, false, false, true, false]);
  assert.deepEqual(['r1', 'r2', 'r3', 'r4', 'zz'].map(b.mine), ['', say + ' 고침', say + ' 고침', '이것도 봐 줘', '']);
  assert.equal(A.spoken(head() + '처음 보는 상황판 글', true).board, '처음 보는 상황판 글');
  assert.equal(A.view(PUB, 'owner').by, 'agent'); assert.equal(A.view(say, 'owner').by, 'me');
});
test('화면으로 가는 말풍선 — 단추로 넣은 일은 «알림 · (상황판이 쓴 지시)», 전체 글은 full 로만', () => {
  const f = path.join(sb.root, 'made.jsonl');
  const u = (t) => JSON.stringify({ type: 'user', timestamp: new Date().toISOString(), message: { role: 'user', content: t } });
  for (const t of [head() + PUB, head() + FIX, '[정기 점검 12/30 00:15 — 상황판에서 체크한 것만, 순서: ㄱ]\nㄴ']) {
    fs.writeFileSync(f, [t, board.REPLY_HEADER + say].map(u).join('\n') + '\n');
    const out = board.withAuthors(board.readMessages(f), 'dddd6666');
    assert.equal(out[0].who, 'system'); assert.match(out[0].text, /^\(상황판이 쓴 지시\) /); assert.ok(!out[0].text.includes('\n')); assert.ok(out[0].full.length > out[0].text.length - 20);
    assert.equal(out[1].who, 'owner'); assert.equal(out[1].text, say);
  }
});
test('상황판 코드가 만드는 글 — «[상황판» 없이 시작하는 것은 asked.js MADE_RE 에 있어야 함', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8') + fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8') + fs.readFileSync(path.join(__dirname, '..', 'feedback.js'), 'utf8');
  for (const x of ["'상황판 공개판 v' + v.next + ' 내기 (' + (why === 'auto' ? '원본 서버가 ", "'Release Server Board v' + v.next + ' (' + (why === 'auto' ? 'queued automatically", "'🔧 AI 테스트에서 나온 문제 고치기 (원래 방 ' + ", "'🔧 Fix the problems the AI test found (original session ' + ", '»)의 이 항목을 진행해 줘:\\n\\n', "'Work on this item from the session log (", "'[배포 준비 — 상황판 실행기]\\n'", "'[Deploy prep — board runner]\\n'", "'[운영 배포 연결 준비] '", "'[Prepare production deploy] ", "'상황판 새 판 ' + u.tag + ' 을 받으려는데 이 서버에서 따로 한 ", "'Installing board ' + u.tag + ' failed because commits made on this server", "'상황판 새 판 ' + tag + ' 이 이 서버 자동 시험을 ", "' failed its self-tests on this server", "' 로 업데이트하면서 설치 때 복사해 둔 틀이", "' and templates copied out at install changed", "'이 서버의 서버 상황판 설치를 마무리한다.", "'Finish the Server Board setup on this server.", "'다른 서버 상황판에서 온 문의를 조사하고 필요하면 고친다.\\n", "'Investigate an inquiry sent from another server\\'s board and fix it if needed.\\n", '님 메모: \' + n', '- Owner note: \' + n', '- 되살릴 것·까닭(\' + OWNER + \' 말): ', '- What and why (owner): ']) assert.ok(src.includes(x), x);
});
