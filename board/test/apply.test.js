'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadBoard } = require('./sandbox');
const A = require('../apply');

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
  assert.equal(why('운영 반영: 다음 배포 때', { noDeploy: true }), 'when'); assert.equal(why('[묶음 대기] 탭'), 'when'); assert.equal(why('[묶음 대기] 탭', { bundle: true }), undefined);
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

test('완료로 넘어가 숨은 일 — 업데이트 뒤 한 번 찾아 «다시 볼 끝난 일» 로 · 맡긴 것·오래된 것·점검 방은 뺌', async () => {
  const now = Date.now(), at = (d) => new Date(now - d * 864e5).toISOString(), reps = {
    1: ['✅ 완료\n서버 창에서 반영해 주세요.\nsudo put-app 7', 2, '탭'], 2: ['⏸ 답 필요\n**할까요?**', 3, '문서'], 3: ['✅ 완료\n[남은 일] 휴대폰 화면', 1, '폰'], 4: ['✅ 완료\n[남은 일] 대기열에 넣었습니다', 1, '넘김'],
    5: ['⏸ 답 필요', 45, '옛 일'], 6: ['⏸ 답 필요', 1, '정기 점검 12/01 00:00'], 7: ['✅ 완료 — 끝', 1, '끝난 일'], 8: ['✅ 완료\n이런 식으로 변경하면 돼요', 1, '색'] };
  const st = { completed: {}, recheck: {}, roomMeta: {}, queue: [], asks: {} };
  for (const [n, [report, d, name]] of Object.entries(reps)) st.completed['s' + n] = { id: 'dd00000' + n, sessionId: 's' + n, name, project: 'demo', confirmedAt: at(d), report };
  board.hiddenScan(st, () => ({ key: 'demo', dir: cwd }), now);
  assert.deepEqual(Object.fromEntries(Object.entries(st.recheck).map(([k, v]) => [k, v.kind])), { s1: 'apply', s2: 'waiting', s3: 'partial' });
  assert.equal(Object.keys(st.completed).length, 8, '완료 기록은 그대로');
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
