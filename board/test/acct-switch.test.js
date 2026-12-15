// 구독·계정 바꾸기 때 일하던 방이 멈추지 않고 이어지는지
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadBoard } = require('./sandbox');

const { board, sb } = loadBoard();
test.after(() => sb.cleanup());
const now = Date.now();

test('계정 바꾼 뒤 «revoked» 등으로 멈춘 방 — 다른 방이 그 뒤 실제로 답했으면 끊김 아님(이어서 할 수 있음)', () => {
  fs.mkdirSync(path.join(sb.home, '.claude'), { recursive: true });
  const cred = path.join(sb.home, '.claude', '.credentials.json');
  fs.writeFileSync(cred, '{}');
  const t = new Date(now - 10 * 60e3); fs.utimesSync(cred, t, t);   // 새 로그인 = 10분 전
  const gone = { status: { loginGone: true }, lastActivity: now - 5 * 60e3 };   // 로그인 «뒤» 에 멈춤(옛 열쇠)
  const v = board.aiView([gone], now);
  assert.equal(v.expired, true);   // 증거 없으면 예전처럼 끊김
  const ok = { status: { code: 'working' }, lastOkAt: now - 60e3 };   // 다른 방이 그 뒤 실제로 답함
  const v2 = board.aiView([gone, ok], now);
  assert.ok(!v2 || !v2.expired);
  board.loginProof.at = now - 30e3;   // 짧은 확인이 통과
  const v3 = board.aiView([gone], now);
  assert.ok(!v3 || !v3.expired);
  board.loginProof.at = 0;
});

test('계정·구독 바꿀 때 나오는 말도 로그인 멈춤으로', () => {
  for (const x of ['API Error: 401 OAuth token has been revoked · Please run /login', 'OAuth access token has been revoked', 'This organization has been disabled. If you think this is a mistake, contact your admin', 'Your sign-in was not accepted.', 'Your session has expired.'])
    assert.ok(board.LOGIN_GONE_RE.test(x), x);
  assert.ok(!board.LOGIN_GONE_RE.test('✅ 완료 — 세션 화면 고침'));
});

test('한도 중 다른 Claude 계정으로 로그인 — 10분 기다리지 않고 바로 확인해 이어서', async () => {
  const cj = path.join(sb.home, '.claude.json');
  const set = (u) => { const d = JSON.parse(fs.readFileSync(cj, 'utf8')); d.oauthAccount = { accountUuid: u, organizationUuid: 'org-' + u }; fs.writeFileSync(cj, JSON.stringify(d)); };
  set('A');
  const st = { lastLimit: { from: now - 3600e3, until: now + 3 * 3600e3 } };
  const b = () => ({ limit: { rooms: 1, until: Date.now() + 3 * 3600e3 }, rooms: [] });
  assert.equal(await board.checkLifted(b(), st, Date.now(), false), true);   // 처음 — 10분 확인(가짜 claude 는 답함)
  assert.equal(st.lastLimit.who, 'A|org-A');
  delete st.limitLifted;
  assert.equal(await board.checkLifted(b(), st, Date.now(), false), false);   // 방금 확인함 — 10분 안엔 안 함
  set('B');
  assert.equal(await board.checkLifted(b(), st, Date.now(), false), true);    // 계정 바뀜 → 바로
  assert.equal(st.limitLifted.how, 'account');
  delete st.limitLifted;
  assert.equal(await board.checkLifted(b(), st, Date.now(), false), false);   // 같은 바뀐 계정으로는 한 번만
});
