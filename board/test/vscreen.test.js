// 가상 화면 — claude setup-token 화면에서 열쇠·마지막 말 읽기
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const V = require('../vscreen');
const TOK = 'sk-' + 'ant-oat01-' + 'Ab3_dE-fG'.repeat(10) + 'XYZ';

test('바뀐 칸만 다시 그려도(같은 글자 건너뜀) 열쇠를 온전히 읽음', () => {
  // 1) 앞 화면에 같은 줄 자리에 열쇠 앞부분과 같은 글이 있었고 2) 새 그림은 같은 칸을 커서 이동(G)으로 건너뜀
  const first = '\x1b[2G' + TOK.slice(0, 30) + '\r\n';
  const redraw = '\x1b[1A\x1b[2G' + TOK.slice(0, 10) + '\x1b[22G' + TOK.slice(20) + '\r\n';
  const raw = first + redraw;
  assert.equal(V.findToken(raw), TOK);
  // 예전 방식(제어 문자만 지움)은 글자가 빠져 열쇠 모양을 못 찾음 = «1분 안에 열쇠를 받지 못했어요»
  const old = raw.replace(/\x1b\[[0-9;?>]*[a-zA-Z]/g, '').replace(/\r/g, '').match(/sk-[a]nt-oat[0-9]*-[A-Za-z0-9_-]{20,}/g);
  assert.equal(old, null);
});
test('화면 폭에서 접힌 열쇠도 이어 붙임', () => {
  const raw = 'Your OAuth token (valid for 1 year):\r\n\r\n' + TOK + '\r\n';
  assert.equal(V.findToken(raw, 60), TOK);
});
test('줄 지우기·색·링크(OSC 8)·커서 저장 사이에서도', () => {
  const raw = '\x1b7junk line\x1b8\x1b[2K\x1b[1m\x1b]8;;https://x\x07' + TOK.slice(0, 50) + '\x1b[22m' + TOK.slice(50) + '\x1b]8;;\x07\r\n';
  assert.equal(V.findToken(raw), TOK);
});
test('열쇠가 없으면 null · 마지막 화면 말을 돌려줌(열쇠는 가림)', () => {
  const raw = 'Paste code here if prompted\r\n> \r\n\x1b[1A\x1b[2K\x1b[91m✘\x1b[4GOAuth error: That code wasn\'t accepted.\x1b[39m\r\n';
  assert.equal(V.findToken(raw), null);
  const t = V.screenTail(raw);
  assert.ok(t.some((x) => /OAuth error/.test(x)), t.join('|'));
  assert.ok(!V.screenTail('key ' + TOK).join('').includes('oat01'));
});
test('화면엔 «****…끝자리» 로 가리고 복사 신호(OSC 52)로만 보낼 때 — 신호에서 읽음', () => {
  const b64 = Buffer.from(TOK).toString('base64');
  const raw = 'Your OAuth token (valid for 1 year):\r\n' + '*'.repeat(90) + 'Sd1N8Y\r\n';
  assert.equal(V.findToken(raw), null);
  assert.equal(V.masked(raw), true);
  assert.equal(V.findToken(raw + '\x1b]52;c;' + b64 + '\x07'), TOK);
  assert.equal(V.findToken(raw + '\x1bPtmux;\x1b\x1b]52;c;' + b64 + '\x07\x1b\\'), TOK);   // tmux 로 감싼 것도(안의 OSC)
  assert.deepEqual(V.oscKinds(raw + '\x1b]52;c;' + b64 + '\x07'), { 52: 1 });
});
