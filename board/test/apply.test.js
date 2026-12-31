'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadBoard } = require('./sandbox');
const A = require('../apply');
const FM = require('../finish-marks');

const { board, sb } = loadBoard();
test.after(() => sb.cleanup());
const cwd = path.join(sb.root, 'proj'), tdir = path.join(sb.home, '.claude', 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'));
fs.mkdirSync(tdir, { recursive: true });
let id = 'ab000000', sid = '', N = 0; const T0 = Date.now() - 3600e3, CMD = 'T=7 sudo /usr/local/sbin/put-app /srv/demo/7.tar abc123';
let msgs = [];
const say = (who, text, min) => { msgs.push(JSON.stringify({ type: who === 'u' ? 'user' : 'assistant', timestamp: new Date(T0 + min * 60e3).toISOString(), message: { role: who === 'u' ? 'user' : 'assistant', content: who === 'u' ? text : [{ type: 'text', text }], stop_reason: 'end_turn' } })); fs.writeFileSync(path.join(tdir, sid + '.jsonl'), msgs.join('\n') + '\n'); };
const edit = (f) => { const s = board.loadState(); f(s); board.saveState(s); };
const build = async () => { board.resetAgentsCache(); return board.buildBoard(); };
function start(task, touched) {   // 방마다 새 번호 — 처음 한 말은 방 번호로 보관됨
  id = 'ab00000' + (++N); sid = id + '-0000-0000-0000-000000000000'; msgs = []; process.env.FAKE_AGENTS = JSON.stringify([{ id, kind: 'background', sessionId: sid, cwd, name: '요청함 탭', status: 'idle', state: 'idle', startedAt: T0 }]);
  edit((s) => { s.asks = {}; s.queue = []; s.askTerm = {}; s.paused = { all: { at: new Date().toISOString() } }; s.applySince = new Date(T0 - 60e3).toISOString(); s.roomMeta = { [id]: { at: new Date(T0).toISOString(), rootTask: task || '기본 탭을 미완료로 바꿔 줘' } }; });
  say('u', task || '기본 탭을 미완료로 바꿔 줘', 0);
  if (touched !== false) msgs.push(JSON.stringify({ type: 'assistant', timestamp: new Date(T0 + 1000).toISOString(), message: { role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: 'Edit', input: { file_path: cwd + '/a.js' } }] } }), JSON.stringify({ type: 'user', timestamp: new Date(T0 + 2000).toISOString(), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }] } }));
}
const room = (d) => d.rooms.find((r) => r.id === id);
const myQ = () => board.loadState().queue.filter((q) => q.resumeSessionId === sid);

test('반영 명령만 본문에 쓰고 ✅ — 완료 안 됨 · 한 번 돌려줌 · 또 그러면 상황판이 카드 · 했어요 뒤엔 끝남', async () => {
  start(); say('a', '✅ 완료 — 기본 탭을 바꿨습니다.\n서버 창에서 아래 명령으로 반영하세요.\n```\n' + CMD + '\n```', 1);
  await build(); let d = await build();
  assert.equal(room(d).fm.hold, 'human'); assert.equal(room(d).fm.apply.why, 'human');
  assert.equal(myQ().length, 1, '한 번만 돌려줌'); assert.match(myQ()[0].task, /카드로 올리고 다시 보고/);
  assert.equal(Object.keys(board.loadState().asks).length, 0);
  edit((s) => { s.queue = []; s.roomMeta[id].applyAsked = new Date(T0 + 2 * 60e3).toISOString(); });
  say('u', '[상황판 — 카드로 올리고 다시 보고]', 3); say('a', '✅ 완료 — 다 됐고 서버 창에 넣어 주세요.\n' + CMD, 4);
  await build(); d = await build();
  const c = Object.values(board.loadState().asks); assert.equal(c.length, 1, '카드는 한 장'); assert.deepEqual(c[0].terminal, [CMD]); assert.equal(c[0].act, true); assert.match(c[0].question, /\*\*[^*]+\?\*\*/);
  assert.equal(room(d).fm.hold, 'human'); assert.equal(myQ().length, 0, '되묻기는 한 번');
  edit((s) => { s.asks = {}; }); say('u', '했어요', 5); say('a', '✅ 완료 — 들어간 것을 확인했습니다.\n넣은 명령:\n' + CMD, 6);
  d = await build(); assert.ok(!(room(d).fm || {}).hold, '답한 명령을 다시 적은 것은 안 셈'); assert.equal(Object.keys(board.loadState().asks).length, 0);
});

test('그림·설명만 하고 ✅ — 실제로 고치라고 돌려줌 · 시안만 달라던 일과 [반영] 줄은 그대로 받음', async () => {
  const rep = '✅ 완료 — 화면 그림을 만들었습니다.\n이렇게 바꾸면 됩니다.';
  start('요청함을 이런 식으로 변경하고 싶어'); say('a', rep, 1);
  const d = await build(); assert.equal(room(d).fm.hold, 'proposal'); await build(); assert.match(myQ()[0].task, /실제로 고치고/);
  start('요청함 시안만 보여 줘'); say('a', rep, 1); assert.ok(!(room(await build()).fm || {}).hold); assert.equal(myQ().length, 0);
  start(); say('a', rep + '\n[반영] 없음 — 그림만 달라고 답하심', 1); assert.ok(!(room(await build()).fm || {}).hold);
});

test('업데이트 전에 온 보고는 건드리지 않음', async () => {
  start(); say('a', '✅ 완료\n서버 창에서 실행하세요.\n' + CMD, 1); edit((s) => { s.applySince = new Date().toISOString(); });
  assert.ok(!(room(await build()).fm || {}).hold); assert.equal(myQ().length, 0);
  // 지난 2주 것은 🟠 표시만 — 방을 한꺼번에 깨우지 않음 · 옛 «다음 배포 때» 는 표시도 안 함
  edit((s) => { s.applySince = new Date(Date.now() - 864e5).toISOString(); s.applyLive = new Date().toISOString(); });
  await build(); assert.equal(room(await build()).fm.hold, 'human'); assert.equal(myQ().length, 0);
  assert.equal(board.applyOf(Object.assign(board.loadState(), { asks: {}, roomMeta: { zz: { applyProj: { noDeploy: true } } } }), 'zz', '✅ 완료\n운영 반영: 다음 배포 때', Date.now() - 36e5), null);
  edit((s) => { s.applyLive = s.applySince = new Date(0).toISOString(); });
});

test('판정 — 걸려야 할 것과 걸리면 안 되는 것', () => {
  const why = (t, o) => (A.check('✅ 완료\n' + t, Object.assign({ task: '바꿔 줘' }, o)) || {}).why;
  for (const t of ['! bash /srv/x.sh', '- `sudo systemctl reload app`', '서버에서 이 명령으로 반영하세요.', '```\nsudo /usr/local/sbin/put 7\n```', 'Please run this in the server terminal.']) assert.equal(why(t), 'human', t);
  for (const t of ['서버 창에서 실행했습니다: `sudo reload app`', '이미 실행한 명령:\n```\nsudo reload app\n```', 'sudo 가 필요 없습니다.', '«서버 창에 넣어 주세요» 안내를 뺐습니다.', '되돌리려면 아래를 실행하세요.\n```\nsudo undo x\n```', '운영에는 아직 반영하지 않았습니다.', '운영 반영: 다음 배포 때', 'Fixed! All tests pass.', '[반영] 끝남 — 시험 서버\nsudo reload app', '[반영] 나중에 — 상황판 묶음 방 · 403 묶음 때']) assert.equal(why(t), undefined, t);
  assert.equal(why('[반영] 나중에'), 'when'); assert.equal(why('[반영]'), 'when');
  assert.equal(why('운영 반영: 다음 배포 때', { noDeploy: true }), 'when'); assert.equal(why('[묶음 대기] 탭'), 'when'); assert.equal(why('[묶음 대기] 탭', { bundle: true }), 'wait', '들어갈 때까지 반영 대기 (D36)');
  assert.equal(why('! ./go/deploy-x.sh --auto', { deploy: ['deploy-x.sh'] }), undefined, '운영 배포는 배포 버튼');
  assert.equal(why('! bash x.sh', { cards: ['! bash x.sh'] }), undefined); assert.equal(A.check('⏸ 답 필요\nsudo x y'), null);
});

test('방에 주는 글 — 고치는 데까지·[반영] 줄 · 혼자 도는 방은 묶음까지', () => {
  assert.match(board.taskHeader(), /실제로 고쳐 반영까지[\s\S]*\[반영\] 끝남/);
  const st = { bundles: {} }, p = { key: 'demo', bundle: true };
  assert.equal(board.bundleNote(p, st, true), ''); assert.match(board.bundleNote(p, st, false), /커밋까지만/);
  assert.match(board.bundleNote(p, { bundles: { demo: { waits: { a: {} } } } }, true), /커밋까지만/, '기다리는 묶음이 있으면 한 곳에서');
});

test('바꿔 달라는 일인데 파일을 하나도 안 고침 — 보고 글이 뭐라 하든 제안으로 봄', async () => {
  start('요청함 첫 탭을 미완료로 변경해 줘', false); say('a', '✅ 완료 — 요청함 화면입니다. 그림을 보세요.', 1);
  await build(); const d = await build(); assert.equal(room(d).fm.hold, 'proposal');
  assert.ok(A.edited('{"name":"Edit","input":{"replace_all":false,"file_path":"/srv/app/a.js"', '/srv/app')); assert.ok(!A.edited('{"name":"Write","input":{"file_path":"/tmp/shot.html"', '/srv/app'));
  for (const t of ['✅ 완료 — 대기열에 넣었습니다.', '✅ 완료 — 이미 그렇게 돼 있습니다.']) assert.equal(A.check(t, { task: '첫 탭을 변경해 줘', noEdit: true }), null, t);
  assert.equal(A.check('✅ 완료', { task: '왜 안 되는지 확인해 줘', noEdit: true }), null);
});

test('남은 일을 둔 채 ✅ — 방마다 한 번만 되돌려 줌 · 넘긴 번호가 진짜면 끝난 일 · 다시 보고하면 표지가 풀림 (D34)', async () => {
  const live = (f) => edit((s) => { s.leftLive = new Date(0).toISOString(); if (f) f(s); }), rep = '✅ 완료 — 탭을 바꿨습니다.\n[남은 일] 휴대폰 화면 맞추기';
  start(); live(); say('a', rep, 1);
  await build(); let d = await build(); await build();
  assert.equal(room(d).fm.hold, 'left'); assert.equal(myQ().length, 1); assert.match(myQ()[0].task, /남은 일을 끝내거나 넘기고 다시 보고/); assert.match(myQ()[0].task, /휴대폰 화면 맞추기/);
  // 또 번호 없이 오면 두 번째는 안 보냄 · 완료로도 안 받음
  edit((s) => { s.queue = []; s.roomMeta[id].leftAsked = new Date(T0 + 2 * 60e3).toISOString(); });
  say('u', '[상황판 — 남은 일]', 3); say('a', rep, 4); await build(); d = await build(); assert.equal(myQ().length, 0); assert.equal(room(d).fm.hold, 'left');
  // 끝까지 하고 표지 없이 다시 보고 → 풀림
  say('u', '마저 해', 5); say('a', '✅ 완료 — 휴대폰 화면까지 맞췄습니다.', 6); await build(); d = await build();
  assert.ok(!(room(d).fm || {}).hold, '붙어 있던 표지가 풀림'); assert.equal(myQ().length, 0);
  // 없는 번호·작업기록에 적음은 넘김이 아님 · 줄마다 번호가 있어야 함
  const st = { queue: [{ qid: 'my9aaaa1' }], qStarted: { my9bbbb2: {} }, asks: { todomy9c3: {} }, roomMeta: { cafe0009: {} }, completed: {} }, h = (t) => board.handedOf(st, 'cafe0001', FM.parseMarks('✅ 완료\n' + t));
  for (const t of ['[남은 일] 폰 → 넘김: my9aaaa1', '[남은 일] 폰 → 넘김: `my9bbbb2`', '[남은 일] 폰 → 넘김: todomy9c3', '**[남은 일]** 폰 → 방 cafe0009 가 함']) assert.equal(h(t), true, t);
  for (const t of ['[남은 일] 폰', '[남은 일] 폰 → 넘김: my9zzzz9', '[남은 일] 대기열의 새 방이 합니다', '[남은 일] 작업기록에 적음', '[남은 일] 폰 → 넘김: cafe0001', '[남은 일] 폰 → 넘김: my9aaaa1\n[남은 일] 글자 크기']) assert.equal(h(t), false, t);
  st.queue.push({ qid: 'myaxbxfz' });
  for (const t of ['[남은 일] 서버·아이폰 만들기, 그다음 안드로이드 → 넘김: myaxbxfz', '[남은 일] 폰 → 넘김: `myaxbxfz` (대기열)', '[Left undone] phone → handed to: myaxbxfz']) assert.equal(h(t), true, t);
  for (const t of ['[남은 일] 폰 → 넘김: myaxbxfy', '[남은 일] 폰 → 넘김: constructor', '[Left undone] phone → handed to: another session tomorrow, notification settings', '[남은 일] myaxbxfz 화면 고치기']) assert.equal(h(t), false, t);
  // 넘긴 번호가 있으면 되돌리지 않고 완료로 받음 · 표지가 붙어 남지도 않음
  start(); live((s) => { s.queue = [{ qid: 'my9aaaa1', project: 'demo', task: '폰 화면', title: '폰 화면', createdAt: new Date().toISOString() }]; }); say('a', rep + ' → 넘김: my9aaaa1', 1);
  await build(); d = await build(); assert.ok(!room(d).fm.hold); assert.equal(room(d).fm.handed, true); assert.equal(myQ().length, 0); assert.equal((board.loadState().roomMeta[id].seen || {}).left, undefined);
  // 업데이트 전 보고·팀원 방은 되돌리지 않음
  start(); edit((s) => { s.leftLive = new Date().toISOString(); }); say('a', rep, 1); await build(); await build(); assert.equal(myQ().length, 0);
  start(); live((s) => { s.roomBy = { [id]: { user: 'm1' } }; }); say('a', rep, 1); await build(); await build(); assert.equal(myQ().length, 0); live((s) => { s.roomBy = {}; });
  // 옛 «↩ 다시 볼 끝난 일» 기록은 치움
  edit((s) => { s.recheck = { x: {} }; }); await build(); assert.equal(board.loadState().recheck, undefined);
});

test('하지 말라고 적은 명령·지우거나 멈추는 명령은 카드의 붙여 넣을 명령이 되지 않음', () => {
  for (const t of ['주의: 아래 명령은 절대 실행하지 마세요.\n```\nsudo rm -rf /var/lib/x\n```', '다음은 위험하니 쓰지 않습니다:\nsudo systemctl stop nginx', '```\n# 실행 금지\nsudo x y\n```', 'Do not run this:\nsudo x y'])
    assert.equal(A.check('✅ 완료\n' + t, { task: '고쳐 줘' }), null, t);
  assert.deepEqual(A.cardCmds('✅\nsudo put 7', ['sudo put 7']), ['sudo put 7']);
  assert.deepEqual(A.cardCmds('✅\nsudo rm -rf /x', ['sudo rm -rf /x']), []);
  assert.deepEqual(A.cardCmds('✅\nsudo put 7\n위 명령은 두 번 실행하지 마세요', ['sudo put 7']), []);
  const t0 = Date.now(); A.read('✅ ' + '*'.repeat(20000) + '\n' + ' *'.repeat(20000)); assert.ok(Date.now() - t0 < 500);
  const t1 = Date.now(); A.edited('open('.repeat(20000), '/x'); assert.ok(Date.now() - t1 < 500);
});
