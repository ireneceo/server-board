'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { loadBoard } = require('./sandbox');

const { board, sb } = loadBoard({ config: { serverName: '시험서버', team: { members: [{ user: 'kim', name: '김', role: 'member', projects: ['demo'] }] } } });
const auth = board.auth;
test.after(() => sb.cleanup());

let port;
function call(method, p, sock, body) {
  return new Promise((ok, no) => {
    const r = http.request({ host: '127.0.0.1', port, path: p, method, agent: false, headers: { 'x-test-sock': sock, host: 'localhost:8800', origin: 'http://localhost:8800', 'content-type': 'application/json' } }, (res) => {
      let d = ''; res.on('data', (c) => (d += c)); res.on('end', () => { let j = {}; try { j = JSON.parse(d); } catch (_) {} ok({ code: res.statusCode, j }); });
    });
    r.on('error', no); if (body) r.write(JSON.stringify(body)); r.end();
  });
}
async function register() {
  const inv = await call('POST', '/api/auth/invite', 'terminal', { id: 'kim' });
  const reset = decodeURIComponent(inv.j.path.split('reset=')[1]);
  const begin = await call('POST', '/api/auth/setup-begin', 'tunnel', { reset });
  const ok = await call('POST', '/api/auth/setup', 'tunnel', { reset, nonce: begin.j.nonce, password: 'kim long password', code: auth.totpNow(begin.j.secret) });
  assert.equal(ok.code, 200, JSON.stringify(ok.j));
  return begin.j.secret;
}
const settle = () => { const left = 30e3 - (Date.now() % 30e3); return left < 5000 ? new Promise((r) => setTimeout(r, left + 50)) : Promise.resolve(); };
const login = (code) => call('POST', '/api/auth/login', 'tunnel', { id: 'kim', password: 'kim long password', code });

test('시계 5분 빠름 → 로그인 글은 일반 글과 똑같음(곧 맞을 숫자 확인 금지) · 팀 화면에만 어긋남 · 새 링크로 비움', async () => {
  await new Promise((r) => board.server.listen(0, '127.0.0.1', r));
  port = board.server.address().port;
  try {
    const secret = await register();
    // 5분 빠른 휴대폰 숫자 — 로그인은 거절, 안내는 시계
    await settle();
    const fast = await login(auth.totpNow(secret, Date.now() + 5 * 60e3));
    assert.equal(fast.code, 401); assert.equal(fast.j.why, 'totp');
    assert.doesNotMatch(fast.j.message, /빨라요|느려요|분/, '어긋남을 로그인 응답에 내보내지 않음');
    assert.equal(fast.j.message, board.totpWrongMessage('kim'), '빠른 숫자에도 일반 글과 똑같음');
    assert.match(fast.j.message, /새 로그인 링크/, '팀원 = 최종 컨펌자에게 새 링크');
    assert.doesNotMatch(fast.j.message, /dev recover/, '팀원에게 서버 명령을 안내하지 않음');
    let ui = auth.userInfo('kim');
    assert.equal(ui.totpFails, 1); assert.equal(ui.totpSkew, 300); assert.ok(ui.totpFailAt);
    // 3분 느림
    await settle();
    const slow = await login(auth.totpNow(secret, Date.now() - 3 * 60e3));
    assert.equal(slow.j.message, board.totpWrongMessage('kim'));
    assert.equal(auth.userInfo('kim').totpSkew, -180, '팀 화면용 기록에는 어긋남');
    // 아무 숫자 → 일반 순서 안내 + 서버 이름 줄
    const junk = await login('000000' === auth.totpNow(secret) ? '111111' : '000000');
    assert.equal(junk.code, 401);
    assert.match(junk.j.message, /«Server Board · 시험서버»/);
    assert.match(junk.j.message, /예비 코드/);
    ui = auth.userInfo('kim');
    assert.equal(ui.totpFails, 3);
    // 비밀번호가 틀리면 숫자 안내 없음(비밀번호 맞은 뒤에만)
    const badPw = await call('POST', '/api/auth/login', 'tunnel', { id: 'kim', password: 'wrong password!!', code: auth.totpNow(secret, Date.now() + 5 * 60e3) });
    assert.equal(badPw.j.why, 'bad'); assert.doesNotMatch(badPw.j.message, /인증 앱/);
    // 팀 화면 자료에 틀림 기록
    const sess = await call('GET', '/api/auth/sessions', 'terminal');
    const row = sess.j.users.find((u) => u.id === 'kim');
    assert.equal(row.totpFails, 3);
    // 5번째 틀림까지 가서 잠김 → 새 링크로 다시 등록하면 기록·잠금이 비고 바로 로그인
    await login('123456'); await login('654321');
    assert.equal(auth.userInfo('kim').locked, true);
    const secret2 = await register();
    ui = auth.userInfo('kim');
    assert.equal(ui.totpFails, 0); assert.equal(ui.locked, false);
    assert.notEqual(secret2, secret);
    await new Promise((r) => setTimeout(r, 10));
    const good = await login(auth.totpNow(secret2, (Math.floor(Date.now() / 30e3) + 1) * 30e3 + 1000));   // 등록에 쓴 칸 다음 칸
    assert.equal(good.code, 200, JSON.stringify(good.j));
  } finally { board.server.close(); }
});

test('주인 메시지 = dev recover', () => {
  const m = board.totpWrongMessage ? board.totpWrongMessage(board.OWNER_ID || '') : null;
  if (m == null) return;   // 내보내지 않는 판이면 건너뜀
  assert.match(m, /dev recover/);
  assert.match(m, /dev auth-status/, '혼자 쓰는 주인 — 터미널에서 원인 보기');
  assert.doesNotMatch(board.totpWrongMessage('kim'), /dev auth-status/, '팀원에게 서버 명령을 안내하지 않음');
  assert.doesNotMatch(board.totpWrongMessage('kim', true), /시험서버/, '관문 글에는 서버 이름 없음');
});

test('totpSkew — 앞뒤 30초는 null(그건 받아 주는 칸) · 10분 넘으면 null', async () => {
  await settle();
  const s = auth.newTotpSecret();
  assert.equal(auth.totpSkew(s, auth.totpNow(s)), null);
  assert.equal(auth.totpSkew(s, auth.totpNow(s, Date.now() + 11 * 60e3)), null);
  assert.equal(auth.totpSkew(s, auth.totpNow(s, Date.now() - 2 * 60e3)), -120);
  assert.equal(auth.totpSkew(s, 'abc'), null);
});

test('등록(새 링크) 중 시계가 4분 빠름 → 시계 안내 · 아무 숫자 → 일반 안내 · 맞는 숫자 → 등록', async () => {
  await new Promise((r) => board.server.listen(0, '127.0.0.1', r));
  port = board.server.address().port;
  try {
    const inv = await call('POST', '/api/auth/invite', 'terminal', { id: 'kim' });
    const reset = decodeURIComponent(inv.j.path.split('reset=')[1]);
    const begin = await call('POST', '/api/auth/setup-begin', 'tunnel', { reset });
    const sec = begin.j.secret;
    await settle();
    const fast = await call('POST', '/api/auth/setup', 'tunnel', { reset, nonce: begin.j.nonce, password: 'kim long password', code: auth.totpNow(sec, Date.now() + 4 * 60e3) });
    assert.equal(fast.code, 400); assert.match(fast.j.message, /약 4분 빨라요/);
    const junk = await call('POST', '/api/auth/setup', 'tunnel', { reset, nonce: begin.j.nonce, password: 'kim long password', code: '000000' === auth.totpNow(sec) ? '111111' : '000000' });
    assert.equal(junk.code, 400); assert.doesNotMatch(junk.j.message, /빨라요|느려요/);
    const ok = await call('POST', '/api/auth/setup', 'tunnel', { reset, nonce: begin.j.nonce, password: 'kim long password', code: auth.totpNow(sec) });
    assert.equal(ok.code, 200, JSON.stringify(ok.j));
  } finally { board.server.close(); }
});
