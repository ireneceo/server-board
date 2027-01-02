'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const { makeSandbox } = require('./sandbox');
const s = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

test('질문 정리(저장함)는 틈보다 앞', () => {
  const a = s.indexOf('async function buildBoard0('), b = s.slice(a, s.indexOf('\n}\n', a));
  const gap = b.indexOf('await lastDevDoneFromGit');
  assert.ok(gap > 0 && b.indexOf('collectAsks(') > 0 && b.indexOf('collectAsks(') < gap);
  assert.ok(!/collectAsks\(|saveState\(/.test(b.slice(gap)));
  const st = b.indexOf('\n  let st = freshSt();'), ask = b.indexOf('collectAsks('), re = b.lastIndexOf('st = freshSt();', ask);
  assert.ok(st > 0 && st < re && re < ask && !/\bawait\b/.test(b.slice(re, ask)));
  assert.ok(!/saveState\(st\)/.test(b), '묶음 안에서 st 를 직접 저장하지 않음');
  for (const f of ['browseSettle(', 'browseDupTick(', 'browseFixTick(', 'askLinesTick(', 'finishTick(']) assert.ok(b.indexOf(f) > 0 && b.indexOf(f) < st, f);
});

test('진짜로 켠 상황판 — 일꾼 길로 온 접속도 누구인지 가림(사람 로그인 없이는 주인이 아님) · 관문은 nginx 아니면 거절', { skip: !fs.existsSync('/proc/net/tcp') && 'no /proc' }, async () => {
  const net = require('net').createServer(); await new Promise((r) => net.listen(0, '127.0.0.1', r)); const port = net.address().port; await new Promise((r) => net.close(r));
  const sb = makeSandbox({ config: { port } });
  const env = Object.assign({}, process.env, { HOME: sb.home, CLAUDE_BIN: path.join(sb.bin, 'claude'), BOARD_AUTH_DIR: path.join(sb.dir, 'secrets'), CLAUDECODE: '1' }); delete env.BOARD_TEST_SOCK;
  const p = spawn(process.execPath, [path.join(sb.dir, 'server.js')], { env, cwd: sb.dir, stdio: 'ignore' });
  const get = (u, headers) => new Promise((ok, no) => { const q = http.get({ host: '127.0.0.1', port, path: u, headers, agent: false }, (r) => { r.resume(); r.on('end', () => ok(r.statusCode)); }); q.on('error', no); });
  try {
    let up = 0; for (let i = 0; i < 100 && !up; i++) up = await get('/api/ping').catch(() => new Promise((r) => setTimeout(() => r(0), 150)));
    assert.ok(up);
    const codes = await Promise.all(Array.from({ length: 30 }, () => get('/__gate/check', { 'x-gate-host': 'dev.demo.test' })));
    assert.deepEqual([...new Set(codes)], [403]);
  } finally { p.kill('SIGKILL'); await new Promise((r) => p.once('exit', r)); }
});
