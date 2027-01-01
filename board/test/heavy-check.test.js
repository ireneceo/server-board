'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { loadBoard } = require('./sandbox');
const { board, sb } = loadBoard();
test.after(() => sb.cleanup());
const heavy = require(path.join(sb.dir, 'heavy-check.js')), runner = board.runner;

test('목록 — 상황판과 실행 전 검사(deploy-busy)가 같은 답', () => {
  const HIT = ['node scripts/health-check.js --quiet', '/usr/bin/node /x/scripts/health-check.js', 'cd a && node dev/scripts/verify-all.js --only mount', 'node scripts/e2e/run.js --suite patrol', 'npx playwright test', 'npm run test:e2e', '/x/e2e/nightly-patrol.sh'];
  const MISS = ['node scripts/health-check.js --category=pos', 'node --check scripts/health-check.js', 'node scripts/verify-all.js --list', 'cat scripts/health-check.js', 'npm run build', 'node server.js'];
  const bin = [path.join(__dirname, '../../bin/deploy-busy'), path.join(__dirname, '../../kit/bin/deploy-busy')].find((f) => fs.existsSync(f));
  for (const [list, want] of [[HIT, true], [MISS, false]]) for (const c of list) {
    assert.equal(!!heavy.match(c), want, c);
    if (bin) assert.equal(spawnSync('python3', ['-I', bin, 'match', '/x'], { input: c, env: Object.assign({}, process.env, { DEPLOY_BUSY_BOARD: sb.dir }) }).status, want ? 0 : 1, 'deploy-busy: ' + c);
  }
});

test('묶음 — 검사·기다리는 셸만 · 빌드나 개발 서버는 아님', () => {
  const P = (pid, ppid, cmd, wrap) => ({ pid, ppid, cmd, wrap: !!wrap, owner: 1 });
  const ts = heavy.trees([P(10, 1, 'until ! pgrep x; do sleep 5; done; node scripts/health-check.js', true), P(11, 10, 'sleep 5'),
    P(20, 1, 'npm run dev', true), P(21, 20, 'node server.js'), P(30, 1, 'x', true), P(31, 30, 'node scripts/verify-all.js')]);
  const by = Object.fromEntries(ts.map((t) => [t.root.pid, t]));
  assert.ok(by[10].wait && by[10].heavy && !by[10].running, '기다리는 중 — 아직 도는 검사는 아님');
  assert.equal(by[10].all.length, 2);
  assert.ok(!by[20].wait && !by[20].heavy);
  assert.ok(by[30].running);
  // 빌드가 도는 묶음은 두고(뒤에 검사가 이어져도), 기다리는 껍데기는 «도는 검사» 로 안 셈 — 배포와 서로 기다리지 않게 (Fable 완료 검증)
  const one = (...l) => heavy.trees(l)[0];
  assert.equal(one(P(1, 0, 'mem-slot run b 3000 -- npm run build', true), P(2, 1, 'bash /x/mem-slot run b 3000 -- npm run build'), P(3, 2, 'node vite build')).end, false);
  assert.equal(one(P(1, 0, 'until x; do sleep 5; done; npm run build && node scripts/health-check.js', true), P(2, 1, 'npm run build')).end, false);
  assert.equal(one(P(1, 0, 'until x; do sleep 5; done; npm run build', true), P(2, 1, 'sleep 5')).end, true);
  assert.equal(by[20].end, false); assert.equal(by[10].end, true); assert.equal(by[30].end, true);
  for (const c of ['timeout 7200 bash -c deploy-busy wait && node scripts/health-check.js', 'bash /x/mem-slot run c 100 -- node scripts/health-check.js']) {
    const t = one(P(1, 0, c, true), P(2, 1, c), P(3, 2, 'sleep 10')); assert.equal(t.running, null, c); assert.equal(t.end, true, c);
  }
});

test('끝난 방 판정 — 이어서 할 방·일하는 방·터미널 창은 그대로', () => {
  const now = Date.now(), old = now - 10 * 60000, R = (o) => Object.assign({ kind: 'background', alive: false, turnOpen: false, lastReport: '', lastReportAt: old }, o);
  const f = (r, o) => heavy.roomOver(r, Object.assign({ now }, o));
  assert.equal(f(R(), { stopped: true }), true);
  assert.equal(f(R(), { parked: true }), true);
  assert.equal(f(R({ lastReport: '✅ 완료' })), true);
  assert.equal(f(R({ lastReport: '✅ 완료', lastReportAt: now - 1000 })), false, '방금 끝남 — 3분은 둠');
  assert.equal(f(R({ lastReport: '🕓 진행 중 — 검사 기다림' })), false, '깨워서 이어서 할 방');
  assert.equal(f(R({ lastReport: '✅ 완료', lastActivity: old + 5 * 60000 })), false, '✅ 뒤에 새 차례를 시작함');
  assert.equal(f(R({ alive: true, turnOpen: true, lastReport: '✅ 완료' }), { stopped: true }), false);
  assert.equal(f(R({ kind: 'interactive', lastReport: '✅ 완료' })), false);
  assert.equal(f(null, { ownerAlive: true }), false);
  assert.equal(f(null, { ownerAlive: false, kept: true }), false, '목록엔 없지만 대화가 남은 방 — 이어서 할 수 있음');
  assert.equal(f(null, { ownerAlive: false }), true);
});

// 진짜 프로세스로 — 방이 띄운 것처럼 환경·감싼 셸을 똑같이
const alivePid = (p) => { try { return !/^\d+ \(.*\) Z/.test(fs.readFileSync('/proc/' + p + '/stat', 'utf8')); } catch (_) { return false; } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
test('멈춘 방의 «기다렸다 검사» 는 끝내고, 살아 있는 방의 검사는 배포가 기다린다', async (t) => {
  const dir = path.join(sb.root, 'proj'); fs.mkdirSync(path.join(dir, 'scripts'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'scripts', 'health-check.js'), 'setTimeout(()=>{},60000)');
  const started = [];
  t.after(() => { for (const p of started) try { process.kill(-p, 'SIGKILL'); } catch (_) {} });
  const spawnRoom = (sid, cmd) => {
    const env = { PATH: process.env.PATH, HOME: process.env.HOME, CLAUDE_CODE_SESSION_ID: sid, CLAUDE_PID: '999999999', PM2_HOME: '/x/.pm2' };
    const c = spawn('/bin/bash', ['-c', "eval '" + cmd + "' && pwd -P >/dev/null"], { cwd: dir, env, detached: true, stdio: 'ignore' }); started.push(c.pid); return c.pid;
  };
  const uid = (n) => n + process.pid.toString(16).padStart(7, '0').slice(-7) + '-0000-4000-8000-000000000000', dead = uid('1'), live = uid('2');   // 같은 시험이 동시에 돌아도(공개판 시험) 안 겹치게
  const agent = (sid, o) => Object.assign({ id: sid.slice(0, 8), sessionId: sid, cwd: dir, kind: 'background', name: '방 ' + sid[0], startedAt: Date.now() - 600000 }, o);
  process.env.FAKE_AGENTS = JSON.stringify([agent(dead, { state: 'stopped' }), agent(live, { pid: process.pid, status: 'busy', state: 'working' })]);
  t.after(() => { delete process.env.FAKE_AGENTS; });
  const st = board.loadState(); st.userStopped = { [dead]: new Date().toISOString() }; board.saveState(st);
  const loop = spawnRoom(dead, 'until false; do sleep 1; done; node scripts/health-check.js');
  const server = spawnRoom(dead, 'node -e "setTimeout(()=>{},60000)"');
  const run = spawnRoom(live, 'node scripts/health-check.js --quiet; true');
  const until = async (f) => { for (let i = 0; i < 60 && !f(); i++) await wait(250); };   // 서버가 바쁘면 뜨는 데 몇 초 걸림
  await until(() => heavy.strays(dir).length > 0);
  const proj = { key: 'demo', name: 'Demo', dir };
  const who = await board.checksBefore(proj);
  assert.equal(who.length, 1, JSON.stringify(who)); assert.match(who[0], /«방 2».*health-check\.js/);
  await until(() => !alivePid(loop));
  assert.equal(alivePid(loop), false, '멈춘 방의 기다리는 명령은 끝남');
  assert.equal(alivePid(server), true, '검사가 아닌 명령은 그대로');
  assert.equal(alivePid(run), true, '살아 있는 방의 검사는 그대로(배포가 기다림)');
  process.kill(-run, 'SIGKILL'); await until(() => !heavy.strays(dir).length);
  assert.deepEqual(await board.checksBefore(proj), [], '끝나면 배포가 이어짐');
});

test('밤 전체 검사의 자식 검사는 비켜 주는 일 — 배포가 안 기다림 · 자리표를 안 거치는 검사와 작업방 순찰은 기다림 (2026-12-31 WorkApp 45분 기다리다 그만둠)', () => {
  const low = [/nightly-patrol\.sh/, /full-sweep\.sh/], pm = new Map([
    [10, 1, 'bash /x/e2e/full-sweep.sh'], [11, 10, 'timeout 1200 node scripts/e2e/run.js --suite booking'], [12, 11, 'node scripts/e2e/run.js --suite booking'],
    [13, 12, 'bash /x/bin/mem-slot run workapp-chrome 1500 -- node /x/e2e/run.js --suite booking'], [14, 13, 'node /x/e2e/run.js --suite booking'],
    [15, 10, 'node scripts/deploy-gate-preview.js'], [16, 15, 'node scripts/health-check.js'],
    [20, 1, 'node scripts/e2e/run.js --suite patrol'], [21, 20, 'bash /x/bin/mem-slot run workapp-chrome 1500 -- node run.js']].map(([p, ppid, cmd]) => [p, { ppid, cmd }]));
  for (const p of [11, 12, 14]) assert.equal(heavy.yields(p, low, pm), true, String(p));
  for (const p of [16, 20, 999]) assert.equal(heavy.yields(p, low, pm), false, String(p));
  assert.ok(heavy.procMap().get(process.pid).ppid > 0);
});

test('어디서 멈췄나 — 게이트 번호와 걸린 줄 · 검사 우회 말은 카드에 안 나옴', () => {
  const log = path.join(sb.root, 'a.log');
  fs.writeFileSync(log, '[18:02:10] Safety gate (6/10): 앞 게이트...\n[18:03:00] Safety gate (7/10): 회귀 테스트 (health-check 전체)...\n' + 'x\n'.repeat(200) +
    '  ✗ 1/1 게이트 실패\n   | ✗ [RA] /settings → TIMEOUT: 20000ms\n\x1b[0;31m[ERROR]\x1b[0m 회귀 테스트 실패 — 수정 후 재배포. (긴급 우회: --skip-safety)\n');
  const c = runner.causeOf(log);
  assert.equal(c.where, '게이트 7/10 — 회귀 테스트 (health-check 전체)');
  assert.match(c.line, /^\[RA\] \/settings → TIMEOUT/);
  assert.doesNotMatch(c.title, /skip-safety/);
  fs.writeFileSync(log, 'no steps here\n[ERROR] rsync 실패\n');
  assert.equal(runner.causeOf(log).where, '');
});
test('자동 점검 — 도는 검사·자리표 빌드는 CPU 를 안 써도 안 끊고, 기다리기만 하는 반복은 끝냄 · 몇 초 간격 두 번으로는 판단 안 함', () => {
  const P = (pid, ppid, cmd, wrap) => ({ pid, ppid, cmd, wrap: !!wrap, ticks: 5, ageMs: 40 * 60000, cpuUsed: 0 });
  const gate = [P(1, 0, 'bash scripts/deploy-preflight.sh > x', true), P(2, 1, 'bash scripts/deploy-preflight.sh'), P(3, 2, 'node scripts/gate-stack.js run --mount /b')];
  const build = [P(11, 0, 'mem-slot run b 3000 -- npm run build', true), P(12, 11, 'bash /x/bin/mem-slot run b 3000 -- npm run build'), P(13, 12, 'node vite build')];
  const loop = [P(21, 0, 'until grep -q exit v8.log; do sleep 5; done', true), P(22, 21, 'sleep 5')];
  assert.deepEqual(board.idleOnes([...gate, ...build, ...loop]).map((x) => x.pid), [21, 22]);
  const now = Date.now(), q = () => [P(900001, 0, 'x', true)];
  assert.equal(board.cpuBusy(q(), now), null); assert.equal(board.cpuBusy(q(), now + 5000), null); assert.equal(board.cpuBusy(q(), now + 60000), false);
});
test('«🕓 진행 중» 방 이름표 — «덜 끝남» 이 아니라 무엇을 기다리는지', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /progressOnly\(r\.lastReport\) && idle < STUCK_MS/);
  const s = board.progressStatus({ lastReport: '🕓 진행 중 — 전체 검사가 끝나길 기다립니다', lastActivity: Date.now() }, false, Date.now());
  assert.equal(s.code, 'later'); assert.match(s.label, /검사·빌드 기다리는 중/);
});
