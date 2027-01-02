'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const http = require('http');
const os = require('os');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { loadBoard } = require('./sandbox');

const proj = (key) => ({ key, name: key, dir: '/tmp', stateFile: 'session-state.md', devUrl: 'https://dev.' + key + '.test' });
const CONF = { team: { members: [{ user: 'kim', name: 'Kim', role: 'member', projects: ['offsite'] }, { user: 'lee', role: 'viewer', projects: ['onsite'] }, { user: 'off', role: 'owner', active: false }, { tailscale: 'Ann@Mail.test', role: 'reviewer', projects: ['onsite'] }, { user: 'Bad Name', role: 'owner' }] },
  gate: { projects: { onsite: { on: true, except: ['/hook/', 'ua:Slackbot'] } } } };
const { board, sb } = loadBoard({ projects: [proj('offsite'), proj('onsite')], config: CONF });
const gate = require(path.join(sb.dir, 'gate.js')), GC = require(path.join(sb.dir, 'gate-check.js')), GW = require(path.join(sb.dir, 'gate-watch.js'));
const cfgF = path.join(sb.dir, 'config.json'), genF = path.join(sb.dir, 'secrets', 'gate-gen.json'), keyF = path.join(sb.dir, 'secrets', 'gate-key');
// 진짜 길(접속한 쪽 확인 그대로)과 흉내 길(머리글로 접속한 쪽을 정함) 두 벌
fs.writeFileSync(path.join(sb.dir, 'gc-test.js'), `const c=require('./gate-check').create(process.argv[2]==='real'?{}:{sockOf:(q)=>{const [kind,user]=String(q.headers['x-test-sock']||'').split(':');return {kind,user};}});c.server.listen(0,'127.0.0.1',()=>console.log('PORT '+c.server.address().port));`);
const kids = [];
function start(mode) {
  return new Promise((ok, no) => {
    const k = spawn(process.execPath, [path.join(sb.dir, 'gc-test.js'), mode || 'fake'], { env: Object.assign({}, process.env, { SB_BOARD_DIR: path.join(sb.home, 'dev-server') }), stdio: ['ignore', 'pipe', 'pipe'] });
    kids.push(k); k.stdout.on('data', (d) => { const m = /PORT (\d+)/.exec(d); if (m) ok({ port: Number(m[1]), kill: () => new Promise((r) => { k.on('exit', r); k.kill('SIGKILL'); }) }); });
    let err = ''; k.stderr.on('data', (d) => { err += d; }); k.on('exit', () => no(new Error(err || 'exit')));
  });
}
let bp, gp, real;
test.before(async () => {
  await new Promise((ok) => board.server.listen(0, '127.0.0.1', ok)); bp = board.server.address().port;
  [gp, real] = (await Promise.all([start(), start('real')])).map((x) => x.port);
});
test.after(() => { for (const k of kids) k.kill('SIGKILL'); board.server.closeAllConnections(); board.server.close(); sb.cleanup(); });

const NGINX = 'other:www-data', ON = 'dev.onsite.test', OFF = 'dev.offsite.test', ME = os.userInfo().username.toLowerCase();
function ask(port, o) {
  return new Promise((ok, no) => {
    const headers = Object.assign({ host: 'localhost:8800', 'x-test-sock': o.sock || NGINX, 'x-gate-uri': o.uri || '/a.js' }, o.host === null ? {} : { 'x-gate-host': o.host || ON }, o.headers);
    const q = http.request({ host: '127.0.0.1', port, path: o.path || '/__gate/check', method: o.method || 'GET', agent: o.agent || false, headers }, (r) => { let b = ''; r.on('data', (d) => { b += d; }); r.on('end', () => ok({ code: r.statusCode, cc: r.headers['cache-control'], body: b })); });
    q.on('error', no); q.end(o.body);
  });
}
const ck = (id, host, more) => ({ headers: Object.assign({ cookie: 'sb_gate=' + gate.sign(id, host || ON) }, more) });
const both = async (o, want, msg) => { const [b, g] = await Promise.all([ask(bp, o), ask(gp, o)]); assert.deepEqual([b.code, g.code], [want, want], msg || JSON.stringify(o)); assert.equal(g.cc, 'no-store'); };
const write = (f, t) => { fs.writeFileSync(f + '.t', t); fs.renameSync(f + '.t', f); };
const cfg = (fn) => { const c = JSON.parse(fs.readFileSync(cfgF, 'utf8')); fn(c); write(cfgF, JSON.stringify(c)); };

test('같은 물음이면 상황판과 같은 답', async () => {
  for (const sock of [NGINX, 'agent', 'other:someone', 'root']) await both({ host: OFF, sock }, 204);
  await both({ host: 'DEV.offsite.test:443' }, 204);
  await both({}, 401);
  await both(ck(ME), 204); await both(ck('lee'), 204); await both(ck('ann@mail.test'), 204);
  await both(ck(ME, OFF), 401, '다른 사이트 쿠키'); await both(ck('nobody'), 401); await both(ck('kim'), 403, '맡지 않은 솔루션'); await both(ck('off'), 401, '꺼 둔 사람'); await both(ck('bad name'), 401);
  await both({ uri: '/hook/a' }, 204); await both({ uri: '/hook/../x' }, 401); await both({ uri: '/hook/%2e%2e/x' }, 401); await both({ uri: '/.well-known/acme-challenge/x' }, 204);
  await both({ uri: '/p', headers: { 'user-agent': 'Slackbot 1' } }, 204); await both({ uri: '/api/p', headers: { 'user-agent': 'Slackbot 1' } }, 401);
  await both({ headers: { 'x-board-gate-test': gate.testToken() } }, 204); await both({ headers: { 'x-board-gate-test': 'x'.repeat(48) } }, 401);
  for (const host of ['evil.test', '', null, OFF + '.evil.test']) await both({ host }, 401, String(host));
  for (const sock of ['agent', 'tunnel', 'root', 'owner', 'unknown', 'noproc', 'other:someone']) await both(Object.assign({ sock }, ck(ME)), 403, sock);
  for (const method of ['POST', 'HEAD']) { await both(Object.assign({ method }, ck(ME)), 204); await both({ method }, 401); await both({ method, host: OFF }, 204); }
  await both({ path: '/__gate/check?x=1' }, 401);
});

test('관문 프로그램은 물음에만 답함 — 로그인·화면·다른 길 404', async () => {
  for (const p of ['/', '/__gate/login', '/__gate/logout', '/api/board', '/__gate/check/', '//__gate/check', '/__gate/']) for (const method of ['GET', 'POST']) assert.equal((await ask(gp, { path: p, method })).code, 404, method + ' ' + p);
});

test('진짜 접속 확인 — 내 계정 프로그램은 nginx 가 아님 · 흉내 머리글은 안 통함', async () => {
  const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
  try { for (let i = 0; i < 3; i++) assert.equal((await ask(real, Object.assign({ agent }, ck(ME)))).code, 403); assert.equal((await ask(real, { host: OFF })).code, 204); } finally { agent.destroy(); }
});

test('끊기·빼기·켜기 — 이어 쓰던 접속도 바로 다음 물음부터', async () => {
  const agent = new http.Agent({ keepAlive: true, maxSockets: 1 }), q = (o) => ask(gp, Object.assign({ agent }, o)).then((r) => r.code);
  try {
    const old = ck(ME); assert.equal(await q(old), 204); gate.bump(ME); assert.equal(await q(old), 401); assert.equal(await q(ck(ME)), 204);
    const lee = ck('lee'); assert.equal(await q(lee), 204);
    cfg((c) => { c.team.members[1].projects = ['offsite']; }); assert.equal(await q(lee), 403);
    cfg((c) => { c.team.members[1].projects = ['onsite']; c.team.members[1].active = false; }); assert.equal(await q(lee), 401);
    cfg((c) => { c.team.members[1].active = true; }); assert.equal(await q(lee), 204);
    cfg((c) => { c.team.members.splice(1, 1); }); assert.equal(await q(lee), 401);
    gate.saveSettings({ offsite: { on: true, except: [] }, onsite: { on: true, except: [] } }); assert.equal(await q({ host: OFF }), 401, '켜면 바로');
    gate.saveSettings({ offsite: { on: false }, onsite: { on: true, except: [] } }); assert.equal(await q({ host: OFF }), 204);
  } finally { agent.destroy(); }
});

test('연달아 끊기 — 놓침 0', async () => {
  const agent = new http.Agent({ keepAlive: true, maxSockets: 1 }); let miss = 0;
  try { for (let i = 0; i < 400; i++) { const c = ck(ME); if (i % 3 === 0) await ask(gp, Object.assign({ agent }, c)); gate.bump(ME); if ((await ask(gp, Object.assign({ agent }, c))).code !== 401) miss++; } } finally { agent.destroy(); }
  assert.equal(miss, 0);
});

test('깨짐 — 돌던 중이면 마지막 값 · 처음부터면 503(막힘) · 없음은 새 설치', async () => {
  const good = fs.readFileSync(cfgF, 'utf8');
  write(cfgF, '{"gate": {');
  try {
    assert.equal((await ask(gp, {})).code, 401); assert.equal((await ask(gp, ck(ME))).code, 204); assert.equal((await ask(gp, { host: OFF })).code, 204);
    assert.equal((await ask(bp, {})).code, 401, '상황판도 — 깨졌다고 열리지 않음(전엔 열림)');
    assert.throws(() => gate.saveSettings({ onsite: { on: false } }), undefined, '깨진 설정을 덮어쓰지 않음'); assert.equal(fs.readFileSync(cfgF, 'utf8'), '{"gate": {');
    const n = await start(); for (const o of [{}, ck(ME), { host: OFF }]) assert.equal((await ask(n.port, o)).code, 503);
    write(cfgF, good); assert.equal((await ask(n.port, {})).code, 401, '고치면 바로'); await n.kill();
    fs.renameSync(cfgF, cfgF + '.away'); const m = await start(); assert.equal((await ask(m.port, {})).code, 204, '설정 없음 = 모두 꺼짐'); await m.kill();
  } finally { write(cfgF, good); }
});

test('세대 파일이 깨져도 끊은 쿠키가 되살아나지 않음', async () => {
  fs.rmSync(genF, { force: true }); const c0 = ck('ann@mail.test'); assert.equal((await ask(gp, c0)).code, 204, '없음은 정상');
  gate.bump('ann@mail.test'); assert.equal((await ask(gp, c0)).code, 401);
  const me = ck(ME); write(genF, '{"ann'); assert.equal((await ask(gp, c0)).code, 401);
  const n = await start(); assert.equal((await ask(n.port, c0)).code, 503); await n.kill();
  gate.bump(ME);   // 깨진 채 누군가를 끊으면 새로 만들되 모두 다시 로그인
  for (const c of [c0, me]) assert.equal((await ask(gp, c)).code, 401);
  assert.equal((await ask(gp, ck(ME))).code, 204); assert.equal((await ask(gp, ck('ann@mail.test'))).code, 204);
});

test('열쇠를 못 읽으면 503 · 관문 프로그램은 열쇠를 만들지 않음', async () => {
  const k = fs.readFileSync(keyF, 'utf8');
  try {
    fs.rmSync(keyF); const n = await start(); assert.equal((await ask(n.port, ck(ME))).code, 503); assert.equal(fs.existsSync(keyF), false);
    write(keyF, 'short\n'); assert.equal((await ask(n.port, { headers: { cookie: 'sb_gate=a.b' } })).code, 503); assert.equal(fs.readFileSync(keyF, 'utf8'), 'short\n');
    assert.equal((await ask(n.port, { host: OFF })).code, 204, '꺼진 사이트는 열쇠가 필요 없음'); await n.kill();
  } finally { write(keyF, k); }
  assert.equal((await ask(gp, ck(ME))).code, 204);
});

test('지켜보기 — 진짜·가짜·꺼짐·옛 코드', async () => {
  const conf = path.join(sb.root, 'gate.conf'), kitConf = (f, alt) => { const p = path.join(__dirname, '..', '..', 'kit', f); return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : alt; },   // 업데이트 시험은 board/ 만 꺼내 kit 이 없음
    split = kitConf('nginx-board-gate-split.conf', 'location = /__gate/check {\n    proxy_pass http://board_gate_check/__gate/check;\n}\n');
  fs.writeFileSync(conf, split); assert.equal(GW.used(conf), true); fs.writeFileSync(conf + '1', kitConf('nginx-board-gate.conf', 'location = /__gate/check {\n    proxy_pass http://127.0.0.1:8800/__gate/check;\n}\n')); assert.equal(GW.used(conf + '1'), false); assert.equal(GW.used(conf + 'x'), false);
  assert.deepEqual(await GW.probe(gp, gate.versionMac), { state: 'ok', hash: GC.codeHash(sb.dir) });
  const fake = http.createServer((q, r) => { r.writeHead(q.url.includes('version') ? 200 : 204); r.end(q.url.includes('version') ? JSON.stringify({ hash: GC.codeHash(sb.dir), mac: 'a'.repeat(64) }) : undefined); });
  await new Promise((ok) => fake.listen(0, '127.0.0.1', ok)); const fp = fake.address().port;
  const alerts = [], logs = []; let restarts = 0;
  const d = { port: gp, macOf: gate.versionMac, hash: GC.codeHash(sb.dir), restart: async () => { restarts++; }, log: (x) => logs.push(x), alert: (x) => alerts.push(x), conf, wait: 1 };
  const w = GW.create(d);
  assert.equal(await w.tick(), 'ok'); d.port = fp; assert.equal(await w.tick(), 'fake'); assert.equal(alerts.at(-1), 'fake', '남이 잡은 것은 바로');
  d.port = gp; await w.tick(); assert.equal(alerts.at(-1), null);
  fake.close(); d.port = fp; alerts.length = 0; assert.equal(await w.tick(), 'down?'); assert.equal(alerts.length, 0); assert.equal(await w.tick(), 'down'); assert.deepEqual(alerts, ['down']);
  d.conf = conf + '1'; await w.tick(); assert.equal(alerts.at(-1), null, 'nginx 가 안 쓰면 알리지 않음');
  const o = Object.assign({}, d, { port: gp, hash: 'other', conf }), w2 = GW.create(o); for (let i = 0; i < 5; i++) await w2.tick(); assert.equal(restarts, 2, '옛 코드 — 다시 켜기는 두 번까지');
  o.hash = d.hash; const w3 = GW.create(o); await w3.tick(); assert.equal(restarts, 2);
});

test('서명은 쿠키로 못 씀 · 물음 꼴 확인', async () => {
  for (const p of ['/__gate/version', '/__gate/version?n=zz', '/__gate/version?n=' + 'a'.repeat(65)]) assert.equal((await ask(gp, { path: p })).code, 400);
  const n = crypto.randomBytes(16).toString('hex'), j = JSON.parse((await ask(gp, { path: '/__gate/version?n=' + n })).body);
  assert.equal(gate.verify(n + '.' + Buffer.from(j.mac, 'hex').toString('base64url'), ON), null);
});

test('맨 위 알림 카드 — 한 장만 생기고, 상태가 바뀌면 바뀌고, 나으면 지워짐 · 다른 카드는 그대로', () => {
  const mine = () => Object.values(board.loadState().asks).filter((a) => a.gateWatch).map((a) => a.gateWatch), s0 = board.loadState(); s0.asks.keep = { aid: 'keep', project: 'offsite', title: 't' }; board.saveState(s0);
  board.gateAlert(null); assert.deepEqual(mine(), []); board.gateAlert('down'); assert.deepEqual(mine(), ['down']); board.gateAlert('down'); assert.deepEqual(mine(), ['down']); board.gateAlert('fake'); assert.deepEqual(mine(), ['fake']);
  const a = Object.values(board.loadState().asks).find((x) => x.gateWatch); assert.match(a.question, /\*\*[^*]+\?\*\*/); board.gateAlert(null); assert.deepEqual(mine(), []); assert.ok(board.loadState().asks.keep);
});
