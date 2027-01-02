'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const http = require('http');
const { spawn, spawnSync } = require('child_process');
const { makeSandbox } = require('./sandbox');

const NGINX = ['/usr/sbin/nginx', '/usr/local/sbin/nginx', '/usr/bin/nginx'].find((f) => fs.existsSync(f));
const KIT = path.join(__dirname, '..', '..', 'kit'), skip = !fs.existsSync(path.join(KIT, 'board-gate-install.sh')) ? 'kit 없음(업데이트 시험은 board/ 만 꺼냄)' : NGINX && process.platform === 'linux' ? false : 'nginx 없음';
const proj = (key) => ({ key, name: key, dir: '/tmp', stateFile: 'session-state.md', devUrl: 'https://' + key + '.test' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
let sb, P = {}, kids = {}, R;
// 두 프로그램 — 진짜 gate-check.js 를 부르되 접속한 쪽만 «nginx» 로(시험 nginx 는 내 계정이라) · 상황판 자리도 같은 코드로 흉내
function up(name, port) {
  const k = kids[name] = spawn(process.execPath, [path.join(sb.dir, 'up.js'), String(port), name], { stdio: ['ignore', 'pipe', 'inherit'], env: Object.assign({}, process.env, { SB_BOARD_DIR: path.join(sb.home, 'dev-server'), BOARD_AUTH_DIR: '' }) });
  return new Promise((ok) => k.stdout.once('data', () => ok(k)));
}
const down = (name, sig) => new Promise((ok) => { const k = kids[name]; if (!k || k.exitCode !== null || k.signalCode) return ok(); k.once('exit', ok); k.kill(sig || 'SIGINT'); });
const get = (host, o) => new Promise((ok) => { const t = Date.now(), q = http.request({ host: '127.0.0.1', port: P.web, path: '/a.txt', agent: false, headers: { host }, ...(o || {}) }, (r) => { r.resume(); r.on('end', () => ok({ code: r.statusCode, ms: Date.now() - t })); }); q.on('error', (e) => ok({ code: e.code, ms: Date.now() - t })); q.end(); });
/** fn 이 도는 동안 초당 40번 — 꺼진 사이트 GET·POST, 켜진 사이트(로그인 전) */
async function during(fn) {
  const out = []; let on = true;
  const pump = (async () => { const w = []; for (let i = 0; on; i++) { w.push(get(['off.test', 'on.test'][i % 2], i % 4 === 2 ? { method: 'POST' } : {}).then((r) => out.push(Object.assign(r, { i })))); await sleep(25); } await Promise.all(w); })();
  await sleep(300); await fn(); await sleep(700); on = false; await pump;
  const bad = out.filter((r) => (r.i % 2 ? r.code !== 302 : r.i % 4 === 2 ? r.code !== 405 : r.code !== 200));
  return { n: out.length, bad: bad.map((r) => r.code), max: Math.max(...out.map((r) => r.ms)) };
}
const env = (more) => Object.assign({}, process.env, { ROOT: R, NGINX_T: NGINX + ' -t -c ' + R + '/etc/nginx/nginx.conf', RELOAD: 'true', BOARD: sb.dir, BOARD_AUTH_DIR: path.join(sb.dir, 'secrets') }, more);
const sh = (f, args, more) => spawnSync('bash', [path.join(KIT, f), ...args], { encoding: 'utf8', env: env(more) });
const SITES = ['/etc/nginx/sites-enabled/on:on.test', '/etc/nginx/sites-enabled/off:off.test'];
const tree = () => Object.fromEntries(['board-gate/gate.conf', 'conf.d/board-gate-upstream.conf', 'sites-enabled/on', 'sites-enabled/off'].map((f) => { try { return [f, fs.readFileSync(path.join(R, 'etc/nginx', f), 'utf8')]; } catch (_) { return [f, null]; } }));
/** 시험에서는 include 가 진짜 /etc/nginx 를 가리키지 않게 — 넣은 뒤 임시 폴더로 */
const local = () => { for (const s of ['on', 'off']) { const f = path.join(R, 'etc/nginx/sites-enabled', s); fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replaceAll('include /etc/nginx/', 'include ' + R + '/etc/nginx/')); } };
const unlocal = () => { for (const s of ['on', 'off']) { const f = path.join(R, 'etc/nginx/sites-enabled', s); fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replaceAll('include ' + R + '/etc/nginx/', 'include /etc/nginx/')); } };

test.before(async () => {
  if (skip) return;
  sb = makeSandbox({ projects: [proj('on'), proj('off')] }); R = path.join(sb.root, 'r');
  P = { board: await freePort(), gate: await freePort(), web: await freePort() };
  fs.writeFileSync(path.join(sb.dir, 'config.json'), JSON.stringify({ port: P.board, gatePort: P.gate, gate: { projects: { on: { on: true, except: [] } } } }));
  fs.mkdirSync(path.join(sb.dir, 'secrets'), { recursive: true }); fs.writeFileSync(path.join(sb.dir, 'secrets', 'gate-key'), 'k'.repeat(64) + '\n'); fs.writeFileSync(path.join(sb.dir, 'secrets', 'gate-test-token'), 't'.repeat(48) + '\n');
  fs.writeFileSync(path.join(sb.dir, 'up.js'), `const c=require('./gate-check').create({sockOf:()=>({kind:'other',user:'www-data'})});if(process.argv[3]==='board'){const on=c.server.listeners('request')[0];c.server.removeAllListeners('request');c.server.on('request',(q,r)=>/^\\/__gate\\/version/.test(q.url)?(r.writeHead(404),r.end()):on(q,r));}c.server.listen(Number(process.argv[2]),'127.0.0.1',()=>console.log('up'));const bye=()=>{c.server.close(()=>process.exit(0));c.server.closeIdleConnections();setTimeout(()=>process.exit(0),1500).unref();};process.on('SIGINT',bye);`);
  for (const d of ['etc/nginx/sites-enabled', 'etc/nginx/conf.d', 'www', 'tmp']) fs.mkdirSync(path.join(R, d), { recursive: true });
  fs.writeFileSync(path.join(R, 'www', 'a.txt'), 'hi');
  const t = R + '/tmp';
  fs.writeFileSync(path.join(R, 'etc/nginx/nginx.conf'), `worker_processes 2; daemon off; pid ${t}/pid; error_log ${t}/err.log;
events { worker_connections 512; }
http { access_log off; client_body_temp_path ${t}/b; proxy_temp_path ${t}/p; fastcgi_temp_path ${t}/f; uwsgi_temp_path ${t}/u; scgi_temp_path ${t}/s;
    include ${R}/etc/nginx/conf.d/*.conf;
    include ${R}/etc/nginx/sites-enabled/*;
}
# include /etc/nginx/conf.d/*.conf; 자리 표시 — 설치 스크립트가 찾는 줄은 아래
`);
  for (const s of ['on', 'off']) fs.writeFileSync(path.join(R, 'etc/nginx/sites-enabled', s), `server {\n    listen 127.0.0.1:${P.web};\n    server_name ${s}.test;\n    root ${R}/www;\n}\n`);
});
test.after(async () => { if (skip) return; for (const k of Object.values(kids)) k.kill('SIGCONT'), k.kill('SIGKILL'); await sleep(200); sb.cleanup(); });

test('설치 — 관문 프로그램이 없거나 가짜면 상황판에 바로 묻는 조각', { skip }, async () => {
  const conf = path.join(R, 'etc/nginx/nginx.conf'); fs.writeFileSync(conf, fs.readFileSync(conf, 'utf8').replace(`include ${R}/etc/nginx/conf.d/*.conf;`, `include conf.d/*.conf;`));   // -c 가 가리키는 폴더 기준
  const a = sh('board-gate-install.sh', SITES, { NGINX_T: 'true' }); assert.equal(a.status, 0, a.stdout + a.stderr);
  let t = tree(); assert.match(t['board-gate/gate.conf'], new RegExp('proxy_pass http://127\\.0\\.0\\.1:' + P.board + '/__gate/check;')); assert.equal(t['conf.d/board-gate-upstream.conf'], null);
  const fake = http.createServer((q, r) => { r.writeHead(200); r.end(JSON.stringify({ hash: 'x', mac: 'a'.repeat(64) })); }); await new Promise((ok) => fake.listen(P.gate, '127.0.0.1', ok));
  const b = await new Promise((ok) => { const k = spawn('bash', [path.join(KIT, 'board-gate-install.sh'), ...SITES], { env: env({ NGINX_T: 'true' }) }); k.on('exit', ok); }); fake.close(); fake.closeAllConnections();
  assert.equal(b, 0); assert.equal(tree()['conf.d/board-gate-upstream.conf'], null, '가짜가 답하면 넣지 않음');
});

test('설치 — 관문 프로그램이 답하면 새 조각 · 두 번 불러도 같음 · 실패하면 전부 되돌림', { skip }, async () => {
  await up('board', P.board); await up('gate', P.gate);
  const before = tree();
  const f = sh('board-gate-install.sh', SITES, { NGINX_T: 'false' }); assert.equal(f.status, 1); assert.match(f.stdout, /되돌립니다/); assert.deepEqual(tree(), before);
  const bad = sh('board-gate-install.sh', [...SITES.slice(0, 1), '/etc/nginx/sites-enabled/off:off.test'], { NGINX_T: 'true', BOARD_AUTH_DIR: '/nonexistent' }); assert.equal(bad.status, 0); assert.equal(tree()['conf.d/board-gate-upstream.conf'], null, '열쇠를 못 읽으면 예전 조각');
  const a = sh('board-gate-install.sh', SITES, { NGINX_T: 'true' }); assert.equal(a.status, 0, a.stdout + a.stderr);
  const t = tree(); assert.match(t['conf.d/board-gate-upstream.conf'], new RegExp('server 127\\.0\\.0\\.1:' + P.gate + ' max_fails')); assert.match(t['conf.d/board-gate-upstream.conf'], new RegExp('127\\.0\\.0\\.1:' + P.board + ' backup'));
  assert.doesNotMatch(t['board-gate/gate.conf'] + t['conf.d/board-gate-upstream.conf'].replace(/^#.*$/gm, ''), /880[01]/);
  assert.equal(sh('board-gate-install.sh', SITES, { NGINX_T: 'true' }).status, 0); assert.deepEqual(tree(), t); for (const s of ['on', 'off']) assert.equal(t['sites-enabled/' + s].split('board-gate/gate.conf').length, 2);
  const f2 = sh('board-gate-install.sh', SITES, { NGINX_T: 'false' }); assert.equal(f2.status, 1); assert.deepEqual(tree(), t);
  local(); const c = spawnSync(NGINX, ['-t', '-c', path.join(R, 'etc/nginx/nginx.conf')], { encoding: 'utf8' }); assert.equal(c.status, 0, c.stderr);
});

test('끊김 — 관문·상황판을 하나씩 다시 켜도 오류 0 · 둘 다 꺼지면 막힘', { skip, timeout: 60000 }, async (t) => {
  kids.nginx = spawn(NGINX, ['-c', path.join(R, 'etc/nginx/nginx.conf')], { stdio: 'ignore' }); await sleep(500);
  assert.equal((await get('off.test')).code, 200); assert.equal((await get('on.test')).code, 302); assert.equal((await get('on.test', { headers: { host: 'on.test', 'x-board-gate-test': 't'.repeat(48) } })).code, 200);
  assert.notEqual((await get('off.test', { path: '/__gate/version?n=' + 'a'.repeat(32) })).code, 200, '바깥에서 안 닿음');
  assert.equal((await get('off.test', { path: '/__gate/check' })).code, 404, 'internal');
  let r = await during(async () => { for (let i = 0; i < 3; i++) { await down('gate'); await sleep(400); await up('gate', P.gate); await sleep(400); } }); t.diagnostic('관문 다시 켜기 3번 ' + JSON.stringify(r)); assert.deepEqual(r.bad, []);
  r = await during(async () => { await down('gate', 'SIGKILL'); await sleep(300); await up('gate', P.gate); }); t.diagnostic('관문 죽음 ' + JSON.stringify(r)); assert.deepEqual(r.bad, []);
  r = await during(async () => { await down('board'); await sleep(1500); await up('board', P.board); }); t.diagnostic('상황판 다시 켜기 ' + JSON.stringify(r)); assert.deepEqual(r.bad, []); assert.ok(r.max < 500, String(r.max));
  kids.board.kill('SIGSTOP'); r = await during(() => sleep(1500)); kids.board.kill('SIGCONT'); t.diagnostic('상황판이 바빠 답 못 함 ' + JSON.stringify(r)); assert.deepEqual(r.bad, []); assert.ok(r.max < 500, String(r.max));
  kids.gate.kill('SIGSTOP'); const s = await get('off.test'); kids.gate.kill('SIGCONT'); t.diagnostic('관문이 받고 답 없음 ' + JSON.stringify(s)); assert.equal(s.code, 200); assert.ok(s.ms < 7000, String(s.ms));
  await down('gate'); await down('board'); for (const h of ['off.test', 'on.test']) assert.equal((await get(h)).code, 500, '둘 다 꺼짐 = 막힘');
  await up('gate', P.gate); await up('board', P.board); assert.equal((await get('off.test')).code, 200);
});

test('빼기 — 하나만 빼면 upstream 은 남고, 다 빼면 지움', { skip }, () => {
  unlocal();
  const a = sh('board-gate-uninstall.sh', [SITES[0]]); assert.equal(a.status, 0, a.stderr); let t = tree(); assert.doesNotMatch(t['sites-enabled/on'], /board-gate/); assert.ok(t['conf.d/board-gate-upstream.conf']);
  const b = sh('board-gate-uninstall.sh', [SITES[1]]); assert.equal(b.status, 0, b.stderr); t = tree(); assert.equal(t['conf.d/board-gate-upstream.conf'], null);
});

test('설치 실패 — 사이트 파일이 링크여도 원본이 그대로', { skip }, () => {
  const av = path.join(R, 'etc/nginx/sites-available'); fs.mkdirSync(av, { recursive: true }); const f = path.join(av, 'ln'), txt = 'server {\n    server_name ln.test;\n}\n'; fs.writeFileSync(f, txt);
  const l = path.join(R, 'etc/nginx/ln'); fs.symlinkSync(f, l);
  for (const more of [{ NGINX_T: 'false' }, { NGINX_T: 'true', PATH: path.join(R, 'nopy') + ':' + process.env.PATH }]) {
    fs.mkdirSync(path.join(R, 'nopy'), { recursive: true }); fs.writeFileSync(path.join(R, 'nopy', 'python3'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    const before = tree(), r = sh('board-gate-install.sh', ['/etc/nginx/ln:ln.test'], more); assert.equal(r.status, 1, r.stdout + r.stderr); assert.equal(fs.readFileSync(f, 'utf8'), txt); assert.equal(fs.lstatSync(l).isSymbolicLink(), true); assert.deepEqual(tree(), before);
  }
  const ok = sh('board-gate-install.sh', ['/etc/nginx/ln:ln.test'], { NGINX_T: 'true' }); assert.equal(ok.status, 0, ok.stdout + ok.stderr); assert.match(fs.readFileSync(f, 'utf8'), /board-gate/);
  assert.equal(sh('board-gate-uninstall.sh', ['/etc/nginx/ln']).status, 0); assert.equal(fs.readFileSync(f, 'utf8'), txt); assert.equal(fs.lstatSync(l).isSymbolicLink(), true);
});
