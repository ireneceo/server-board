'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const http = require('http');
const os = require('os');
const { loadBoard } = require('./sandbox');

const proj = (key) => ({ key, name: key, dir: '/tmp', stateFile: 'session-state.md', devUrl: 'https://dev.' + key + '.test' });
const { board, sb } = loadBoard({ projects: [proj('offsite'), proj('onsite')], config: { team: { members: [{ user: 'kim', name: 'Kim', role: 'member', projects: ['offsite'] }] }, gate: { projects: { onsite: { on: true, except: ['/hook/'] } } } } });
const gate = require(path.join(sb.dir, 'gate.js'));
let port; const looked = [];   // 물음마다 «접속한 쪽을 찾았나»
test.before(async () => {
  board.server.on('request', (q, r) => r.on('finish', () => looked.push(q.socket._sock !== undefined)));
  await new Promise((ok) => board.server.listen(0, '127.0.0.1', ok)); port = board.server.address().port;
});
test.after(() => { board.server.closeAllConnections(); board.server.close(); sb.cleanup(); });

function ask(host, sock, o = {}) {
  looked.length = 0;
  return new Promise((ok, no) => {
    const headers = Object.assign({ host: 'localhost:8800', 'x-test-sock': sock, 'x-gate-uri': '/a.js' }, host ? { 'x-gate-host': host } : {}, o.headers);
    const q = http.request({ host: '127.0.0.1', port, path: o.path || '/__gate/check', method: o.method || 'GET', agent: o.agent || false, headers }, (r) => {
      r.resume(); r.on('end', () => setImmediate(() => ok({ code: r.statusCode, cc: r.headers['cache-control'], looked: looked[0] })));
    });
    q.on('error', no); q.end();
  });
}
const ME = os.userInfo().username.toLowerCase();   // 주인 = 상황판을 돌리는 계정
const NGINX = 'other:www-data';

test('꺼진 사이트 — 204 · no-store · 접속한 쪽을 찾지 않음', async () => {
  for (const h of ['dev.offsite.test', 'DEV.offsite.test:443']) assert.deepEqual(await ask(h, NGINX), { code: 204, cc: 'no-store', looked: false }, h);
  for (const s of ['agent', 'other:someone']) assert.equal((await ask('dev.offsite.test', s)).code, 204, '누가 물어도 같은 답 — ' + s);   // 전엔 403 · 알려지는 것은 «꺼져 있다» 뿐(사이트를 열면 아는 것)
});

test('켜진 사이트 — 전과 같음: nginx 만, 로그인 필요 401 · 맡지 않은 사람 403 · 예외·로그인한 사람 204', async () => {
  const h = 'dev.onsite.test', ck = (id, host) => ({ headers: { cookie: 'sb_gate=' + gate.sign(id, host || h) } });
  assert.deepEqual(await ask(h, NGINX), { code: 401, cc: 'no-store', looked: true });
  for (const s of ['agent', 'tunnel', 'other:someone']) assert.equal((await ask(h, s)).code, 403, s);
  assert.equal((await ask(h, NGINX, { headers: { 'x-gate-uri': '/hook/a' } })).code, 204);
  assert.equal((await ask(h, NGINX, ck(ME))).code, 204);
  assert.equal((await ask(h, NGINX, ck(ME, 'dev.offsite.test'))).code, 401, '다른 사이트 쿠키');
  assert.equal((await ask(h, NGINX, ck('nobody'))).code, 401);
  assert.equal((await ask(h, NGINX, ck('kim'))).code, 403, '맡지 않은 솔루션');
  // 로그인 끊기 — 바로 다음 물음부터
  const old = ck(ME); gate.bump(ME); assert.equal((await ask(h, NGINX, old)).code, 401);
});

test('모르는 주소·주소 없음·다른 길 — 빠른 길로 새지 않음', async () => {
  for (const h of ['evil.test', '', 'dev.offsite.test.evil.test']) assert.deepEqual(await ask(h, NGINX), { code: 401, cc: 'no-store', looked: true }, h);
  const off = 'dev.offsite.test';
  assert.equal((await ask(off, 'other:someone', { path: '/__gate/login' })).code, 403);
  assert.equal((await ask(off, NGINX, { path: '/__gate/login' })).code, 404);
  for (const p of ['/__gate/check?x=1', '/__gate/check/', '//__gate/check']) assert.equal((await ask(off, NGINX, { path: p })).looked, true, p);
  assert.equal((await ask(off, NGINX, { method: 'POST' })).looked, true);
  assert.equal((await ask(off, NGINX, { headers: { host: 'evil.test' } })).code, 403, '상황판 주소 이름 확인이 먼저');
});

test('켜면 2초 안에 막힘 — 이어 쓰던 접속도', async () => {
  const agent = new http.Agent({ keepAlive: true, maxSockets: 1 }), h = 'dev.offsite.test', f = path.join(sb.dir, 'config.json');
  try {
    assert.equal((await ask(h, NGINX, { agent })).code, 204);
    const c = JSON.parse(fs.readFileSync(f, 'utf8')); c.gate.projects.offsite = { on: true, except: [] }; fs.writeFileSync(f, JSON.stringify(c));   // 화면 저장(캐시 바로 비움)이 아니라 파일만 바뀐 경우
    const t = Date.now(); let r;
    do { await new Promise((ok) => setTimeout(ok, 100)); r = await ask(h, NGINX, { agent }); } while (r.code === 204 && Date.now() - t < 4000);
    assert.equal(r.code, 401); assert.ok(Date.now() - t < 2500, String(Date.now() - t));
    gate.saveSettings({ offsite: { on: false }, onsite: { on: true, except: [] } }); assert.equal((await ask(h, NGINX)).code, 204);
    gate.saveSettings({ offsite: { on: true, except: [] }, onsite: { on: true, except: [] } }); assert.equal((await ask(h, NGINX)).code, 401, '화면에서 켜면 바로');
  } finally { agent.destroy(); }
});
