'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { loadBoard } = require('./sandbox');

const S1 = 'aaaa0001-0000-0000-0000-000000000000';
const { board, sb } = loadBoard({ projects: undefined });
test.after(() => sb.cleanup());
const srvDir = path.join(sb.home, 'dev-server');
fs.writeFileSync(path.join(srvDir, 'projects.json'), JSON.stringify([
  { key: 'demo', name: 'Demo', dir: path.join(sb.root, 'proj'), stateFile: 'session-state.md', devUrl: 'https://dev.demo.test', devLogin: true },
  { key: 'server', name: 'Server', dir: srvDir, stateFile: 'session-state.md', devUrl: 'http://localhost:8800', devLogin: true },
]));

let port;
function req(method, url, body, sock, headers = {}) {
  return new Promise((ok, no) => {
    const h = Object.assign({ host: 'localhost:8800', 'x-test-sock': sock }, headers);
    if (method === 'POST') Object.assign(h, { origin: 'http://localhost:8800', 'content-type': 'application/json' });
    const pr = http.request({ host: '127.0.0.1', port, path: url, method, agent: false, headers: h }, (r) => {
      let d = ''; r.on('data', (c) => d += c); r.on('end', () => { let j = {}; try { j = JSON.parse(d); } catch (_) {} ok({ code: r.statusCode, j, text: d, h: r.headers }); });
    });
    pr.on('error', no); pr.end(method === 'POST' ? JSON.stringify(body || {}) : undefined);
  });
}
const codeOf = (u) => decodeURIComponent(u.split('#code=')[1]);

test('next 검사 — 같은 사이트 경로만', () => {
  for (const ok of ['/', '/a?b=1#c', '/api/x']) assert.equal(board.nextOk(ok), true, ok);
  for (const bad of ['//evil.com', '/\\evil.com', 'http://x', '', '/a\nb', '/a\\b', 'x'.repeat(5)]) assert.equal(board.nextOk(bad), false, JSON.stringify(bad));
});

test('사람 버튼은 server 에 안 만듦 (Fable ⑧)', () => {
  assert.equal(board.openAsUrl({ key: 'server', devLogin: true, devUrl: 'http://localhost:8800' }, 'http://localhost:8800/', { as: 'owner' }), null);
  assert.ok(board.openAsUrl({ key: 'demo', devLogin: true, devUrl: 'https://dev.demo.test' }, 'https://dev.demo.test/x', { as: 'owner' }));
});

test('보기 전용 로그인 — 받기·쓰기 막힘·사람 길에선 무시', async () => {
  process.env.FAKE_AGENTS = JSON.stringify([{ id: 'c0ffee01', kind: 'background', sessionId: S1, cwd: srvDir, name: 'srv', status: 'busy', pid: 999999, startedAt: 1 }]);
  board.resetAgentsCache();
  await new Promise((r) => board.server.listen(0, '127.0.0.1', r));
  port = board.server.address().port;
  try {
    const get = async () => { const r = await req('POST', '/api/browse-login', { project: 'server', as: 'owner', next: '/' }, 'agent', { 'x-test-session': S1 }); assert.equal(r.code, 200, JSON.stringify(r.j)); assert.match(r.j.url, /^http:\/\/localhost:8800\/dev-login#code=/); return codeOf(r.j.url); };
    // 화면 — AI 프로그램 접속에만 · CSP
    const pg = await req('GET', '/dev-login', null, 'agent');
    assert.equal(pg.code, 200); assert.match(pg.h['content-security-policy'], /default-src 'none'/); assert.match(pg.text, /api\/auth\/dev-login/);
    assert.notEqual((await req('GET', '/dev-login', null, 'tunnel')).code, 200, '사람 길엔 화면 없음');
    // 코드 쓰기 — 사람 길은 403, noproc 도 403
    const c1 = await get();
    assert.equal((await req('POST', '/api/auth/dev-login', { code: c1 }, 'tunnel')).code, 403);
    assert.equal((await req('POST', '/api/auth/dev-login', { code: c1 }, 'noproc')).code, 403);
    // 고친 코드 400 · 맞는 코드 200 + 쿠키 · 다시 409
    const bad = c1.slice(0, -2) + (c1.endsWith('AA') ? 'BB' : 'AA');
    assert.equal((await req('POST', '/api/auth/dev-login', { code: bad }, 'agent')).code, 400);
    const ok = await req('POST', '/api/auth/dev-login', { code: c1 }, 'agent');
    assert.equal(ok.code, 200, JSON.stringify(ok.j)); assert.equal(ok.j.dev_login.next, '/');
    const ck = String(ok.h['set-cookie']).match(new RegExp(board.VIEW_COOKIE + '=([0-9a-f]{64})'));
    assert.ok(ck, '쿠키'); assert.match(String(ok.h['set-cookie']), /HttpOnly/); assert.match(String(ok.h['set-cookie']), /SameSite=Strict/);
    assert.equal((await req('POST', '/api/auth/dev-login', { code: c1 }, 'agent')).code, 409, '한 번만');
    const cookie = { cookie: board.VIEW_COOKIE + '=' + ck[1] };
    // 화면 자료 — 주인 + view
    const b = await req('GET', '/api/board', null, 'agent', cookie);
    assert.equal(b.code, 200); assert.equal(b.j.me.role, 'owner'); assert.equal(b.j.me.view, true); assert.equal(b.j.me.fresh, false);
    assert.equal((await req('GET', '/api/board', null, 'agent')).j.me.role, 'agent', '쿠키 없으면 AI 그대로');
    // 쓰기 전부 막힘 (Fable ①) — 버튼·로그인·browse-login(다른 솔루션) 모두
    for (const u of ['/api/asks', '/api/rooms', '/api/resume', '/api/pause', '/api/manual', '/api/auth/logout', '/api/auth/login', '/api/browse-login', '/api/attach']) {
      const r = await req('POST', u, { project: 'demo', as: 'owner', scope: 'all', on: false }, 'agent', cookie);
      assert.equal(r.code, 403, u); assert.equal(r.j.code, 'VIEW', u);
    }
    // 받기·다른 솔루션 시험 로그인·로그인 목록·백업 훑기도 (Fable ②③)
    for (const u of ['/api/open-as?project=demo&as=owner&next=/', '/api/files/fabcdefgh12', '/api/backup-dl/' + 'a'.repeat(32), '/api/auth/sessions', '/api/backup-copies?p=demo', '/api/runner/next', '/__gate/x']) {
      assert.equal((await req('GET', u, null, 'agent', cookie)).code, 403, u);
    }
    // 알림은 설정을 쓰지 않고 빈 모양
    const n = await req('GET', '/api/notices', null, 'agent', cookie);
    assert.equal(n.code, 200); assert.deepEqual(n.j.notices, []);
    // 같은 쿠키를 사람 길에서 — 무시(로그인 필요)
    assert.equal((await req('GET', '/api/board', null, 'tunnel', cookie)).code, 401);
    assert.equal(board.decideWho({ kind: 'tunnel' }, null, '', false, true).role, 'anon', '사람 길에선 view 무시');
    assert.equal(board.decideWho({ kind: 'agent' }, { id: 'owner' }, '', false, true).drop, 'session-from-agent', '사람 쿠키를 든 AI 는 그대로 끊음');
    // 다른 역할 코드는 안 됨
    const sig = board.signDevLogin(board.devLoginSecret('server', true), { as: 'member', scope: {}, next: '/', exp: Date.now() + 60000, n: 'b'.repeat(32) });
    assert.equal((await req('POST', '/api/auth/dev-login', { code: sig }, 'agent')).j.error, 'unknown_role');
    const exp = board.signDevLogin(board.devLoginSecret('server', true), { as: 'owner', scope: {}, next: '/', exp: Date.now() - 1, n: 'c'.repeat(32) });
    assert.equal((await req('POST', '/api/auth/dev-login', { code: exp }, 'agent')).j.error, 'invalid_code', '기한 지남');
    const nx = board.signDevLogin(board.devLoginSecret('server', true), { as: 'owner', scope: {}, next: '/\\evil.com', exp: Date.now() + 60000, n: 'd'.repeat(32) });
    assert.equal((await req('POST', '/api/auth/dev-login', { code: nx }, 'agent')).j.error, 'bad_next');
    // 다른 솔루션 비밀로 서명한 코드는 안 됨
    const other = board.signDevLogin(board.devLoginSecret('demo', true), { as: 'owner', scope: {}, next: '/', exp: Date.now() + 60000, n: 'e'.repeat(32) });
    assert.equal((await req('POST', '/api/auth/dev-login', { code: other }, 'agent')).j.error, 'invalid_code');
    // 모르는 토큰은 AI 그대로
    assert.equal((await req('GET', '/api/board', null, 'agent', { cookie: board.VIEW_COOKIE + '=' + 'f'.repeat(64) })).j.me.role, 'agent');
  } finally { board.server.closeAllConnections(); await new Promise((r) => board.server.close(r)); delete process.env.FAKE_AGENTS; board.resetAgentsCache(); }
});
