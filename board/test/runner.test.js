// 💻 내 컴퓨터 크롬 — 모두(사람마다 자기 컴퓨터) · BROWSE_PLAN.md 10절 · Fable 설계 PASS-with-changes 검증 목록
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { loadBoard } = require('./sandbox');

const MEMBERS = [
  { user: 'mem', name: '팀원', role: 'member', projects: ['demo'] },
  { user: 'rev', name: '검토', role: 'reviewer', projects: ['demo'] },
  { user: 'vw', name: '보기', role: 'viewer', projects: ['demo'] },
];
const { board, sb } = loadBoard({ projects: undefined, mac: true, config: { team: { memberRunner: true, members: MEMBERS } } });
test.after(() => sb.cleanup());
fs.writeFileSync(path.join(sb.home, 'dev-server', 'projects.json'), JSON.stringify([
  { key: 'demo', name: 'Demo', dir: path.join(sb.root, 'proj'), stateFile: 'session-state.md', devUrl: 'https://dev.demo.test' },
]));
fs.mkdirSync(path.join(sb.dir, 'runner'), { recursive: true });
fs.writeFileSync(path.join(sb.dir, 'runner', 'dev-chrome.sh'), '#!/bin/bash\necho runner\n');
fs.writeFileSync(path.join(sb.dir, 'runner', 'dev-chrome.ps1'), '# ps1\n');
const keys = require(path.join(sb.dir, 'runner-keys.js'));   // 상황판과 같은 모듈(같은 연결 코드 표)
const team = (on) => board.setTeamForTest({ memberRunner: on, members: MEMBERS });

let port;
const call = (method, p, body, headers) => new Promise((ok, no) => {
  const data = body === undefined ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
  const rq = http.request({ host: '127.0.0.1', port, path: p, method, agent: false, headers: Object.assign({ host: 'localhost:8800' }, data ? { 'content-type': 'application/json' } : {}, headers || {}) }, (r) => {
    let d = ''; r.on('data', (c) => { d += c; }); r.on('end', () => ok({ code: r.statusCode, text: d, type: r.headers['content-type'] }));
  });
  rq.on('error', no); if (data) rq.end(data); else rq.end();
});
const run = (p, body, sock, key, extra) => call('POST', p, body || {}, Object.assign({ 'x-test-sock': sock }, /^\/api\/mac-jobs/.test(p) ? { origin: 'http://localhost:8800' } : {}, key ? { authorization: 'Bearer ' + key } : {}, extra || {}));
const pair = async (user, sock, name) => { const c = keys.makePair(user).code; const r = await run('/api/runner/pair', { code: c, name: name || 'mac' + Math.random().toString(36).slice(2, 7) }, sock); return { r, key: (r.text.match(/^KEY (\S+)/m) || [])[1] }; };
const owner = { role: 'owner', user: 'owner', name: '__OWNER__', projects: ['*'], via: 'terminal' };

test('연결·열쇠·들어온 길·일 나눔 (Fable 검증 목록)', async () => {
  team(true);
  await new Promise((r) => board.server.listen(0, '127.0.0.1', r));
  port = board.server.address().port;
  try {
    // 실행기 파일 — 정해진 이름만 · text/plain
    let r = await call('GET', '/runner/dev-chrome.sh', undefined, { 'x-test-sock': 'other:mem' });
    assert.equal(r.code, 200); assert.match(r.type, /text\/plain/); assert.match(r.text, /runner/);
    assert.equal((await call('GET', '/runner/../server.js', undefined, { 'x-test-sock': 'other:mem' })).code !== 200, true);
    assert.equal((await call('GET', '/runner/x.sh', undefined, { 'x-test-sock': 'other:mem' })).code !== 200, true);

    // 연결 — 그 사람 통로로만 · 코드 한 번
    let c = keys.makePair('mem').code;
    r = await run('/api/runner/pair', { code: c, name: 'x' }, 'other:rev');
    assert.equal(r.code, 403, '남의 통로로는 연결 못 함');
    r = await run('/api/runner/pair', { code: c, name: 'x' }, 'other:mem');
    assert.equal(r.code, 403, '길이 틀려 태운 코드는 다시 못 씀');
    c = keys.makePair('mem').code;
    r = await run('/api/runner/pair', { code: c, name: 'x' }, 'agent');
    assert.equal(r.code, 403, 'AI 방 길 거절');
    const m1r = await run('/api/runner/pair', { code: c, name: 'mac' }, 'other:mem');   // AI 길에서 거절된 코드는 타지 않음 — 본인이 쓸 수 있음
    const m1 = { r: m1r, key: (m1r.text.match(/^KEY (\S+)/m) || [])[1] };
    assert.equal(m1.r.code, 200, m1.r.text); assert.ok(m1.key);
    { const again = await run('/api/runner/pair', { code: c, name: 'x' }, 'other:mem');   // 답을 못 받은 맥이 3분 안에 다시 물음 → 같은 열쇠(새 기기 아님)
      assert.equal(again.code, 200, again.text); assert.equal((again.text.match(/^KEY (\S+)/m) || [])[1], m1.key, '같은 열쇠');
      assert.equal((await run('/api/runner/pair', { code: c, name: 'x' }, 'other:rev')).code, 403, '남의 통로로는 다시 받기도 못 함'); }
    // 사람당 3개
    await pair('mem', 'other:mem'); await pair('mem', 'other:mem');
    assert.equal((await pair('mem', 'other:mem')).r.code, 409, '4번째 기기 거절');
    { const n0 = keys.list('mem').length, nm = keys.list('mem').slice(-1)[0].name; assert.equal((await pair('mem', 'other:mem', nm)).r.code, 200, '같은 컴퓨터 다시 연결은 옛 열쇠를 바꿈'); assert.equal(keys.list('mem').length, n0); }
    // 보기만은 연결 못 함
    assert.equal((await pair('vw', 'other:vw')).r.code, 403);

    // 브라우저 요청 거절 · JSON 만
    assert.equal((await run('/api/runner/next', {}, 'other:mem', m1.key, { origin: 'http://localhost:8800' })).code, 403);
    assert.equal((await run('/api/runner/next', {}, 'other:mem', m1.key, { cookie: 'x=1' })).code, 403);
    assert.equal((await run('/api/runner/next', {}, 'other:mem', m1.key, { 'sec-fetch-site': 'cross-site' })).code, 403);
    assert.equal((await run('/api/runner/next', 'x', 'other:mem', m1.key, { 'content-type': 'text/plain' })).code, 415);

    // 열쇠 + 길 둘 다
    assert.equal((await run('/api/runner/next', {}, 'other:mem', m1.key)).text, 'NONE\n');
    assert.equal((await run('/api/runner/next', {}, 'tunnel', m1.key)).code, 403, '맞는 열쇠라도 주인 통로로는 안 됨');
    assert.equal((await run('/api/runner/next', {}, 'other:rev', m1.key)).code, 403, '다른 계정 통로');
    assert.equal((await run('/api/runner/next', {}, 'agent', m1.key)).code, 403, 'AI 방');

    // 일 — 담당 따라 · 옛 SSH 실행기는 주인 일만
    const st = board.loadState();
    st.asks = Object.assign(st.asks || {}, {
      todom1: { aid: 'todom1', kind: 'todo', project: 'demo', title: '팀원 카드', links: ['https://dashboard.stripe.com/'], steps: [] },
      todoo1: { aid: 'todoo1', kind: 'todo', project: 'demo', title: '주인 카드', links: ['https://developer.apple.com/'], steps: [] },
      todom2: { aid: 'todom2', kind: 'todo', project: 'demo', title: '링크 없는 팀원 카드', links: [], steps: [] },
    });
    st.todoAssign = { todom1: { user: 'mem', by: '__OWNER__', at: new Date().toISOString() }, todom2: { user: 'mem', by: '__OWNER__', at: new Date().toISOString() } };
    board.saveState(st);
    r = await run('/api/mac-jobs', { tid: 'todom1', plan: '1. 웹훅 화면', room: 'abcd1234' }, 'agent');
    assert.equal(r.code, 200, r.text);
    assert.equal((await run('/api/mac-jobs', { tid: 'todom2', room: 'abcd1234' }, 'agent')).code, 400, '링크 없는 카드는 팀원 컴퓨터로 안 감');
    r = await run('/api/mac-jobs', { tid: 'todoo1' }, 'terminal');
    assert.equal(r.code, 200, r.text);
    assert.equal((await run('/api/mac-jobs', { tid: 'todom1' }, 'terminal')).code, 400, '주인도 팀원 담당 카드는 자기 컴퓨터로 못 보냄');
    assert.equal((await run('/api/mac-jobs', { tid: 'todom1', room: 'abcd1234' }, 'agent')).code, 409, '이미 기다리는 카드');
    r = await run('/api/mac-jobs', { test: true }, 'terminal'); assert.equal(r.code, 200, r.text);
    r = await run('/api/mac-jobs', { test: true }, 'terminal'); assert.equal(r.code, 200, '시험 일 다시 누르면 바꿔 넣음 ' + r.text);
    assert.match(JSON.parse(r.text).message, /아직 일을 받으러 오지 않았어요/);
    // ✍ 직접 적은 일 — 사람만 · 자기 컴퓨터로 · 바로 허락(ok) · 주소는 http(s) 만
    r = await run('/api/mac-jobs', { free: { text: '상품 이름·가격 모아 줘', url: 'https://dev.demo.test/list' } }, 'terminal'); assert.equal(r.code, 200, r.text);
    { const fj = Object.values(board.loadState().macJobs).find((j) => /^free:/.test(j.tid)); assert.ok(fj); assert.equal(fj.ok, true); assert.equal(fj.user, board.OWNER_ID); assert.match(fj.card, /상품 이름/); assert.equal(board.runnerJobStill(board.loadState(), fj), ''); const s5 = board.loadState(); delete s5.macJobs[fj.mid]; board.saveState(s5); }
    assert.equal((await run('/api/mac-jobs', { free: { text: 'x' } }, 'agent')).code, 403, 'AI 방은 직접 적은 일 못 만듦');
    assert.equal((await run('/api/mac-jobs', { free: { text: 'x', url: 'javascript:alert(1)' } }, 'terminal')).code, 400);
    assert.equal((await run('/api/mac-jobs', { free: { text: '  ' } }, 'terminal')).code, 400);
    { const r0 = await run('/api/mac-jobs', { free: { text: '여기 있는 업무들 다 제대로 해' } }, 'terminal'); assert.equal(r0.code, 400); assert.match(r0.text, /주소/); }
    r = await run('/api/mac-jobs', { free: { text: '이 화면 제목 읽기 https://dev.demo.test/a' } }, 'terminal'); assert.equal(r.code, 200, r.text);
    { const s6 = board.loadState(); const fj = Object.values(s6.macJobs).find((j) => /^free:/.test(j.tid)); assert.deepEqual(fj.sites, ['dev.demo.test']); delete s6.macJobs[fj.mid]; board.saveState(s6); }
    // 끝난 일 결과는 올린 AI 방으로 한 번 돌려보냄 · 방이 일하는 중이면 기다림 · 취소·오래된 것·✍ 은 안 보냄
    {
      const now = Date.now(), iso = new Date(now - 60e3).toISOString();
      const st = { queue: [], userStopped: {}, macJobs: {
        a: { mid: 'a', tid: 'todoA', room: 'abcd1234', project: 'workapp', title: 'T', state: 'held', result: '⏸ 로그인 필요', doneAt: iso },
        b: { mid: 'b', tid: 'todoB', room: 'abcd1234', project: 'workapp', title: 'T', state: 'fail', result: '❌ 취소 — 카드가 없어졌어요', doneAt: iso },
        c: { mid: 'c', tid: 'free:1', project: 'server', title: 'T', state: 'done', result: '✅', doneAt: iso },
        d: { mid: 'd', tid: 'todoD', room: 'ffff0000', project: 'studyapp', title: 'T', state: 'done', result: '✅ 다 함', doneAt: new Date(now - 5 * 864e5).toISOString() },
        e: { mid: 'e', tid: 'todoE', room: 'eeee1111', project: 'studyapp', title: 'T', state: 'done', result: '✅ 다 함 <x>', doneAt: iso } } };
      const rooms = [{ id: 'abcd1234', sessionId: 'S1', cwd: '/x', kind: 'background', turnOpen: true }];
      assert.equal(board.queueMacRelay(rooms, st, now), true);
      assert.equal(st.queue.length, 1, '방이 없는 e 만 새 일로');
      assert.equal(st.queue[0].macRelay, 'e'); assert.ok(!st.queue[0].resumeSessionId); assert.match(st.queue[0].task, /‹x›/);
      assert.ok(!st.macJobs.a.relayed); assert.equal(st.macJobs.b.relayed, 'skip'); assert.ok(!st.macJobs.c.relayed); assert.equal(st.macJobs.d.relayed, 'skip');
      rooms[0].turnOpen = false; board.queueMacRelay(rooms, st, now);
      assert.equal(st.queue.length, 2); assert.equal(st.queue[1].resumeSessionId, 'S1'); assert.match(st.queue[1].task, /⏸/);
      board.queueMacRelay(rooms, st, now); assert.equal(st.queue.length, 2, '한 번만');
    }
    { const s2 = board.loadState(); const tj = Object.entries(s2.macJobs).filter(([, j]) => j.tid === 'mactest'); assert.equal(tj.length, 1, '시험 일은 하나만'); for (const [k] of tj) delete s2.macJobs[k]; board.saveState(s2); }
    const jobs = Object.values(board.loadState().macJobs);
    assert.equal(jobs.find((j) => j.tid === 'todom1').user, 'mem');
    assert.equal(jobs.find((j) => j.tid === 'todoo1').user, board.OWNER_ID);
    // 옛 SSH 실행기 — 주인 일만
    r = await run('/api/mac-jobs/next', {}, 'terminal');
    const legacy = JSON.parse(r.text);
    assert.equal(legacy.job.title, '주인 카드');
    assert.equal(JSON.parse((await run('/api/mac-jobs/next', {}, 'terminal')).text).job, null, '팀원 일은 안 줌');
    // 새 실행기 — 내 일만 · 이름은 일 주인
    r = await run('/api/runner/next', {}, 'other:mem', m1.key);
    assert.match(r.text, /^JOB mac/); assert.match(r.text, /TITLE 팀원 카드/); assert.match(r.text, /AI 작업방 abcd1234/); assert.match(r.text, /PLAN 1\. 웹훅 화면/);
    assert.match(r.text, /팀원 가 이 컴퓨터에서 승인한/); assert.doesNotMatch(r.text, /__OWNER__/);
    const mid = r.text.match(/^JOB (\S+)/)[1];
    // 끝내기 — 같은 기기만
    const other = keys.list('mem').find((d) => d.id !== keys.check(m1.key).id);
    assert.ok(other);
    const m2key = (await pair('rev', 'other:rev')).key;
    assert.equal((await run('/api/runner/done', { mid, state: 'done', b64: '' }, 'other:rev', m2key)).code, 404, '남의 일');
    assert.equal((await run('/api/runner/done', { mid, state: 'done', b64: Buffer.from('✅ 다 함 sk_live_ABCDEFGH12345678').toString('base64') }, 'other:mem', m1.key)).text, 'OK\n');
    const done = board.loadState().macJobs[mid];
    assert.equal(done.state, 'done'); assert.match(done.result, /‹가림›/);
    // 담당이 바뀌면 받아 갈 때 취소
    const st2 = board.loadState();
    st2.asks.todom3 = { aid: 'todom3', kind: 'todo', project: 'demo', title: '바뀔 카드', links: ['https://x.test/'], steps: [] };
    st2.todoAssign.todom3 = { user: 'mem', by: '__OWNER__', at: new Date().toISOString() };
    board.saveState(st2);
    assert.equal((await run('/api/mac-jobs', { tid: 'todom3', room: 'abcd1234' }, 'agent')).code, 200);
    const st3 = board.loadState(); delete st3.todoAssign.todom3; board.saveState(st3);
    assert.equal((await run('/api/runner/next', {}, 'other:mem', m1.key)).text, 'NONE\n');
    assert.match(Object.values(board.loadState().macJobs).find((j) => j.tid === 'todom3').result, /담당이 바뀌었어요/);

    // 설정 끄면 OFF · 끊은 열쇠는 GONE
    team(false);
    assert.equal((await run('/api/runner/next', {}, 'other:mem', m1.key)).text, 'OFF\n');
    team(true);
    keys.revokeUser('mem');
    assert.equal((await run('/api/runner/next', {}, 'other:mem', m1.key)).text, 'GONE\n');

    // 틀린 열쇠 11번 — 그 길만 잠시 막고 상황판 화면은 그대로
    for (let i = 0; i < 11; i++) await run('/api/runner/next', {}, 'other:vw', 'rk_' + 'x'.repeat(43));
    assert.equal((await run('/api/runner/next', {}, 'other:vw', 'rk_' + 'x'.repeat(43))).code, 429);
    assert.equal((await call('GET', '/api/ping', undefined, { 'x-test-sock': 'tunnel' })).code, 200);
    assert.equal((await run('/api/runner/next', {}, 'other:rev', m2key)).code, 200, '다른 사람 길은 그대로');

    // 열쇠·코드가 기록·자료·state 에 없음
    const blob = fs.readFileSync(path.join(sb.dir, 'state.json'), 'utf8') + (fs.existsSync(path.join(sb.dir, 'log')) ? fs.readdirSync(path.join(sb.dir, 'log')).map((f) => fs.readFileSync(path.join(sb.dir, 'log', f), 'utf8')).join('') : '');
    assert.doesNotMatch(blob, /rk_[A-Za-z0-9_-]{30}/);
    assert.doesNotMatch(blob, new RegExp(m2key.slice(3, 20)));
    const kf = fs.readFileSync(keys.FILE, 'utf8');
    assert.doesNotMatch(kf, new RegExp(m2key.slice(3, 20)), '열쇠 파일엔 해시만');
    assert.equal(fs.statSync(keys.FILE).mode & 0o777, 0o600);
  } finally { await new Promise((r) => board.server.close(r)); }
});

test('누가 무엇을 보나 — 팀원은 자기 일·자기 기기만 · 길 문지기', async () => {
  team(true);
  const mem = Object.assign(board.personOf('mem'), { via: 'tunnel' }), vw = Object.assign(board.personOf('vw'), { via: 'tunnel' });
  const st = board.loadState();
  const v = board.runnerView ? null : null; void v;
  const out = board.scopeBoard({ mac: { on: true, jobs: [{ user: 'owner' }] }, rooms: [] }, mem);
  assert.ok(out.mac && out.mac.on);
  assert.ok(out.mac.jobs.every((j) => j.user === 'mem'), '자기 일만');
  assert.ok(out.mac.devices.every((d) => d.user === 'mem'), '자기 기기만');
  assert.equal(board.scopeBoard({ mac: { on: true }, rooms: [] }, vw).mac, null, '보기만');
  assert.equal(await board.permit(mem, '/api/runner/code', {}), null);
  assert.equal((await board.permit(vw, '/api/runner/code', {}))[0], 403);
  assert.equal((await board.permit(mem, '/api/mac-jobs', { check: 'x' }))[0], 403, 'AI 테스트 줄 일은 주인만');
  team(false);
  assert.equal((await board.permit(mem, '/api/runner/code', {}))[0], 403, '설정 꺼짐');
  assert.equal(board.scopeBoard({ mac: { on: true }, rooms: [] }, mem).mac, null);
  void st; void owner;
});

test('실행기 단계 알림(hello) — 상황판 💻 칸이 연결됨·설치 남음·로그인 남음을 또렷이', async () => {
  team(true);
  await new Promise((r) => board.server.listen(0, '127.0.0.1', r));
  port = board.server.address().port;
  try {
    const { key } = await pair('rev', 'other:rev');
    assert.ok(key);
    assert.equal((await run('/api/runner/hello', { stage: 'need-login' }, 'other:rev', key)).text, 'OK\n');
    const dev = keys.list('rev').slice(-1)[0];
    assert.equal(board.loadState().runnerStage[dev.id].stage, 'need-login');
    assert.equal((board.loadState().runnerSeen || {}).rev, undefined, '로그인 남음이면 «켜짐» 아님');
    await run('/api/runner/hello', { stage: '<script>' }, 'other:rev', key);
    assert.equal(board.loadState().runnerStage[dev.id].stage, 'ready', '모르는 값은 ready');
    assert.equal((await run('/api/runner/hello', { stage: 'ready' }, 'agent', key)).code, 403, 'AI 방 길 거절');
    assert.equal((await run('/api/runner/hello', { stage: 'ready' }, 'other:rev', key, { origin: 'http://localhost:8800' })).code, 403);
    assert.equal((await run('/api/runner/hello', { stage: 'ready' }, 'other:mem', key)).code, 403, '다른 사람 통로');
    { const d0 = board.runnerView(board.loadState(), Object.assign(board.personOf('rev'), { via: 'tunnel' })).devices.find((d) => d.id === dev.id);
      assert.equal(d0.refused && d0.refused.why, 'path:other', '거절 까닭이 그 기기 줄에'); }
    await run('/api/runner/hello', { stage: 'ready', errs: '11:17 알림(paired) 실패: ERR boom|11:18 상황판에 닿지 않음||' }, 'other:rev', key);
    assert.deepEqual(board.loadState().runnerStage[dev.id].errs, ['11:17 알림(paired) 실패: ERR boom', '11:18 상황판에 닿지 않음']);
    await run('/api/runner/next', {}, 'other:rev', key);
    assert.equal(board.loadState().runnerStage[dev.id].errs.length, 2, '일 받기 뒤에도 까닭은 1시간 남음');
    // 열쇠를 몸통(key)으로 — 머리글이 안 닿는 맥 대비
    assert.equal((await run('/api/runner/hello', { stage: 'ready', key }, 'other:rev')).text, 'OK\n', '몸통 열쇠');
    assert.equal((await run('/api/runner/hello', { stage: 'ready', key: 'rk_' + 'z'.repeat(43) }, 'other:rev')).code, 401, '틀린 몸통 열쇠');
    // 맥 창 진행 글 — 연결 코드로만 · 💻 칸(pairing.trace)에
    { const cr = await call('POST', '/api/runner/code', {}, { 'x-test-sock': 'terminal', origin: 'http://localhost:8800' });
      const code = JSON.parse(cr.text).code; assert.ok(code, cr.text);
      assert.equal((await run('/api/runner/trace', { code, line: '12:00 연결함\u0007' }, 'tunnel')).text, 'OK\n');
      assert.equal((await run('/api/runner/trace', { code: 'ZZZZ-ZZZZ', line: 'x' }, 'tunnel')).code, 403, '모르는 코드');
      const pv = board.runnerView(board.loadState(), Object.assign({}, owner, { user: board.OWNER_ID })).pairing;
      assert.deepEqual(pv.trace, ['12:00 연결함 ']); }
    const v = board.scopeBoard({ mac: board.runnerView(board.loadState(), board.personOf('rev')), rooms: [] }, Object.assign(board.personOf('rev'), { via: 'tunnel' }));
    assert.equal(v.mac.devices.find((d) => d.id === dev.id).stage, 'ready');
    await run('/api/runner/hello', { stage: 'need-login', url: 'https://evil.test/x' }, 'other:rev', key);
    assert.equal(board.loadState().runnerStage[dev.id].url, null, '다른 주소는 버림');
    await run('/api/runner/hello', { stage: 'need-login', url: 'https://claude.ai/oauth/authorize?z-ABC_1' }, 'other:rev', key);
    assert.equal(board.loadState().runnerStage[dev.id].url, 'https://claude.ai/oauth/authorize?z-ABC_1');
    const mine = board.runnerView(board.loadState(), Object.assign(board.personOf('rev'), { via: 'tunnel' }));
    assert.equal(mine.devices.find((d) => d.id === dev.id).loginUrl, 'https://claude.ai/oauth/authorize?z-ABC_1', '기기 주인은 봄');
    const own = board.runnerView(board.loadState(), { role: 'owner', user: 'owner', name: '__OWNER__', projects: ['*'], via: 'terminal' });
    assert.equal(own.devices.find((d) => d.id === dev.id).loginUrl, null, '주인이라도 남의 기기 로그인 주소는 안 봄');
    // 창 없이 도는 실행기(auto) — 허락된 일만 · AI 가 올린 일은 «▶ 실행 허락» 뒤
    const st = board.loadState(); st.asks = st.asks || {}; st.todoAssign = st.todoAssign || {};
    st.asks.todor1 = { aid: 'todor1', kind: 'todo', project: 'demo', title: '검토 카드', links: ['https://dev.demo.test/'], steps: [] };
    st.todoAssign.todor1 = { user: 'rev', by: '__OWNER__', at: new Date().toISOString() };
    board.saveState(st);
    let r = await run('/api/mac-jobs', { tid: 'todor1', room: 'abcd1234' }, 'agent'); assert.equal(r.code, 200, r.text); assert.match(JSON.parse(r.text).message, /실행 허락/);
    const mid = JSON.parse(r.text).mid;
    assert.equal(board.loadState().macJobs[mid].ok, false, 'AI 가 올린 일은 허락 전');
    assert.equal((await run('/api/runner/next', { auto: true }, 'other:rev', key)).text, 'NONE\n', '허락 전엔 서비스가 안 받아 감');
    assert.equal(board.loadState().runnerStage[dev.id].svc, true);
    r = await run('/api/mac-jobs/set', { mid, state: 'ok' }, 'terminal'); assert.equal(r.code, 403, '주인이라도 팀원 컴퓨터로 갈 일은 허락 못 함 (Fable ①)');
    r = await run('/api/mac-jobs/set', { mid, state: 'ok' }, 'agent'); assert.notEqual(r.code, 200, 'AI 방은 허락 못 함');
    { const s4 = board.loadState(); s4.macJobs[mid].ok = true; board.saveState(s4); }   // 팀원 본인이 허락한 것으로
    r = await run('/api/runner/next', { auto: true }, 'other:rev', key); assert.match(r.text, /^JOB /, '허락 뒤 받아 감');
  } finally { await new Promise((r) => board.server.close(r)); }
});
