'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { execFileSync, spawnSync } = require('child_process');
const { loadBoard } = require('./sandbox');

const { board, sb } = loadBoard({ config: { team: {
  approval: true, memberAnswers: 'project', deployConfirm: ['demo'], frontPaths: { demo: ['frontend/src/**'] },
  members: [
    { user: 'des', name: '디', role: 'member', job: 'designer', projects: ['demo'], approval: 'front', answers: 'project' },
    { user: 'pla', name: '기', role: 'member', job: 'planner', projects: ['demo'] },
  ] } } });
test.after(() => sb.cleanup());
const P = path.join(sb.root, 'proj');
const sc = require(path.join(sb.dir, 'front-scope.js'));
const cfg = { dir: P, paths: ['frontend/src/**'] };
for (const f of ['frontend/src/App.vue', 'frontend/src/components/Btn.vue', 'frontend/src/router/authGuard.js', 'frontend/package.json', 'backend/routes/api.js', 'backend/migrations/1.sql', 'frontend/src/scripts/x.sh'])
  { fs.mkdirSync(path.dirname(path.join(P, f)), { recursive: true }); fs.writeFileSync(path.join(P, f), '// x\n'); }
fs.symlinkSync(path.join(P, 'backend'), path.join(P, 'frontend/src/back-link'));
fs.writeFileSync(path.join(P, 'frontend/src/App.vue'), '<template><div>{{ user.name }}</div></template>\n<style>.a{color:red}</style>\n');

test('범위 판정 — 안·밖·늘 빼는 것·링크·«..»', () => {
  const ok = (f) => sc.check(cfg, f, P).ok;
  assert.equal(ok('frontend/src/App.vue'), true);
  assert.equal(ok(path.join(P, 'frontend/src/components/New.vue')), true, '새 파일');
  assert.equal(ok('backend/routes/api.js'), false);
  assert.equal(ok('frontend/src/router/authGuard.js'), false, '로그인·권한 이름(라우트 가드)');
  assert.equal(ok('frontend/package.json'), false);
  assert.equal(ok('frontend/src/scripts/x.sh'), false, '.sh');
  assert.equal(ok('frontend/src/back-link/routes/api.js'), false, '링크로 백엔드');
  assert.equal(ok('frontend/src/../../backend/routes/api.js'), false, '..');
  assert.equal(ok('/etc/passwd'), false);
  assert.equal(ok('.claude/session-state.md'), true, '작업기록은 늘 됨');
  // 상황판 폴더가 어느 솔루션 범위 안이어도 늘 거절 (Fable 완료 검증 1)
  assert.equal(sc.check({ dir: path.dirname(sb.dir), paths: ['board/**'] }, path.join(sb.dir, 'server.js'), sb.dir).ok, false);
  assert.equal(sc.check({ dir: path.dirname(sb.dir), paths: ['board/**'] }, path.join(sb.dir, 'config.json'), sb.dir).ok, false);
  assert.equal(sc.check({ dir: P, paths: [] }, 'frontend/src/App.vue', P).ok, false, '경로 목록 비면 아무것도');
});

test('Bash 허용 목록 — 우회 12종 거절 · 평소 명령 통과', () => {
  const no = [
    'sed -i s/a/b/ backend/routes/api.js',
    'cat > backend/routes/api.js <<EOF\nx\nEOF',
    'node -e "require(\'fs\').writeFileSync(p,1)"',
    'python3 -c "open(\'backend/routes/api.js\',\'w\')"',
    'bash frontend/src/scripts/run.js',
    'git checkout HEAD~1 -- backend/routes/api.js',
    'claude -p "edit backend"',
    'mysql -e "ALTER TABLE users ADD x INT"',
    'npm i left-pad',
    'git push origin main',
    'echo hi > backend/x.js',
    'npm run migrate',
    'git add -A', 'git add backend/routes/api.js', 'git commit -am x', 'git stash', 'cp frontend/src/App.vue backend/x.js', 'rm -rf frontend',
    'find . -name "*.js" -exec sed -i s/a/b/ {} +', 'xargs rm', 'pm2 restart all', 'ssh prod', 'sudo ls', 'curl -X POST https://dev.example.com/api/x -d a=1',
    'curl -o backend/x.js https://e.com', 'echo `rm x`', 'echo $(rm x)', 'tee backend/x.js', 'awk \'{print > "f"}\' a', 'env X=1 rm a',
    // Fable 완료 검증 «실측 ALLOW» — 이제 거절
    "sed 's/.*/touch pwn/e' a", "sed -n 's/a/b/gw backend/x.js' a", "sed -n '1wbackend/x.js' a", 'awk \'BEGIN{print "rm -rf backend" | "sh"}\'', 'awk -i inplace 1 a',
    'sort -o backend/app.js a', 'uniq a backend/app.js', 'rg --pre ./x foo', 'find . -fprint0 backend/x', 'tree -o backend/x', 'git grep -Ovim foo', 'date -s 2020-01-01',
    'git commit backend/app.js -m x', 'git commit . -m x', 'git commit -nm x',
    'npm run lint:fix', 'npm run build:deploy', 'npm run build -- --outDir ../backend --emptyOutDir', 'npx vite build --outDir ../backend --emptyOutDir', 'npx eslint -o backend/x.js src',
    'curl -s -X POST http://127.0.0.1:8800/api/asks --data-binary @- <<EOF\n{"t":"$(rm -rf x)"}\nEOF', 'npm run build &', 'rm frontend/src/$P', 'cp --target-directory=backend frontend/src/App.vue', 'curl -D backend/x https://e.com',
    // 데이터 잠금(15절) — 코드 파일을 지우거나 옛 사본으로 덮는 되돌리기
    'rm frontend/src/components/Old.vue', 'cp /tmp/old/App.vue frontend/src/App.vue', 'mv frontend/src/App.vue frontend/src/App2.vue', 'git rm frontend/src/App.vue',
  ];
  for (const c of no) assert.ok(sc.bashWhy(c, cfg, P), '거절해야: ' + c);
  const yes = [
    'git status', 'git diff --stat', 'git log --oneline -5', 'ls -la frontend/src', 'grep -rn "foo|bar" frontend/src', 'cat frontend/src/App.vue | head -20',
    'npm run build', 'cd frontend && npm run build 2>&1 | tail -5', '~/dev-server/bin/mem-slot run des 1500 -- npm run build', 'npx vue-tsc --noEmit',
    'git add frontend/src/App.vue frontend/src/components/Btn.vue', 'git commit -m "버튼 색"',
    'curl -s -X POST -H \'Content-Type: application/json\' -H \'Origin: http://localhost:8800\' --data-binary @- http://127.0.0.1:8800/api/asks <<EOF\n{"room":"$(basename "$CLAUDE_JOB_DIR")","title":"a > b"}\nEOF',
    'curl -s https://dev.example.com/ | head', 'find frontend -name "*.vue"', 'rm frontend/src/assets/old.png', 'mv frontend/src/a.css frontend/src/b.css', 'ls >/dev/null 2>&1',
    "sed -n '10,20p' frontend/src/App.vue", "sed 's/a/b/g' frontend/src/App.vue", 'git commit -q -m "x"', 'npm run lint', 'npx vite build',
    "curl -s -X POST -H 'Content-Type: application/json' -H 'Origin: http://localhost:8800' --data-binary @- http://127.0.0.1:8800/api/asks <<'EOF'\n{\"t\":\"$(x)\"}\nEOF",
  ];
  for (const c of yes) assert.equal(sc.bashWhy(c, cfg, P), null, '통과해야: ' + c);
});

test('도구 허용 목록 — 모르는 도구·MCP·worktree 거절', () => {
  assert.equal(sc.toolCheck(cfg, 'Read', { file_path: '/etc/hosts' }, P).ok, true);
  assert.equal(sc.toolCheck(cfg, 'Edit', { file_path: path.join(P, 'frontend/src/App.vue'), old_string: '.a{color:red}', new_string: '.a{color:blue}' }, P).ok, true, 'Vue 스타일 블록');
  assert.equal(sc.toolCheck(cfg, 'Edit', { file_path: path.join(P, 'frontend/src/App.vue'), old_string: '{{ user.name }}', new_string: '{{ user.phone }}' }, P).ok, false, 'Vue 화면 틀(파서 없음 → 잠금)');
  assert.equal(sc.toolCheck(cfg, 'Write', { file_path: path.join(P, 'frontend/src/style.css'), content: '.b{}' }, P).ok, true, 'css');
  assert.equal(sc.toolCheck(cfg, 'Write', { file_path: path.join(P, 'frontend/src/components/New.vue'), content: '<template/>' }, P).ok, false, '새 코드 파일 → 제안');
  assert.equal(sc.toolCheck(cfg, 'Write', { file_path: path.join(P, 'backend/routes/api.js') }, P).ok, false);
  assert.equal(sc.toolCheck(cfg, 'NotebookEdit', { notebook_path: path.join(P, 'backend/a.ipynb') }, P).ok, false);
  for (const t of ['mcp__workapp__create_task', 'EnterWorktree', 'Monitor', 'CronCreate', 'RemoteTrigger', 'SendMessage', 'Workflow', 'Nope']) assert.equal(sc.toolCheck(cfg, t, {}, P).ok, false, t);
  assert.equal(sc.toolCheck(cfg, 'Agent', { prompt: 'x' }, P).ok, true);
  assert.equal(sc.toolCheck(cfg, 'Agent', { prompt: 'x', isolation: 'worktree' }, P).ok, false);
});

test('훅 프로그램 — 거절 exit 2 · 통과 0 · 기록 · 설정 못 읽으면 거절', () => {
  const cf = path.join(sb.root, 'dcfg.json'); fs.writeFileSync(cf, JSON.stringify(cfg));
  const run = (inp, c = cf) => spawnSync(process.execPath, [path.join(sb.dir, 'front-guard.js'), c], { input: JSON.stringify(inp), encoding: 'utf8' });
  const a = run({ session_id: 's1', tool_name: 'Edit', tool_input: { file_path: path.join(P, 'backend/routes/api.js') }, cwd: P });
  assert.equal(a.status, 2); assert.match(a.stderr, /바로 진행 범위/);
  assert.equal(run({ session_id: 's1', tool_name: 'Edit', tool_input: { file_path: path.join(P, 'frontend/src/App.vue'), old_string: 'color:red', new_string: 'color:blue' }, cwd: P }).status, 0);
  assert.equal(run({ session_id: 's1', tool_name: 'Bash', tool_input: { command: 'git push' }, cwd: P }).status, 2);
  assert.equal(run({ tool_name: 'Read' }, path.join(sb.root, 'none.json')).status, 2, '설정 없음');
  const lines = fs.readFileSync(cf.replace(/\.json$/, '.log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(lines.length, 3); assert.deepEqual(lines.map((l) => l.ok), [false, true, false]); assert.equal(lines[0].sid, 's1');
});

let port;
const tok = {};
function as(id, url, body, extra = {}) {
  return new Promise((ok, no) => {
    const headers = Object.assign({ 'x-test-sock': id === 'agent' ? 'agent' : id === 'owner' ? 'terminal' : 'tunnel', host: 'localhost:8800', origin: 'http://localhost:8800', 'content-type': 'application/json' }, extra);
    if (tok[id]) headers.cookie = 'sb_sess_8800=' + encodeURIComponent(tok[id]);
    const r = http.request({ host: '127.0.0.1', port, path: url, method: body ? 'POST' : 'GET', agent: false, headers }, (res) => { let d = ''; res.on('data', (c) => (d += c)); res.on('end', () => { let j = {}; try { j = JSON.parse(d); } catch (_) {} ok([res.statusCode, j]); }); });
    r.on('error', no); if (body) r.write(JSON.stringify(body)); r.end();
  });
}

test('넣기 — 디자이너 바로 진행 · 다른 것은 제안 · AI 방이 넣은 일은 그 사람 제안', async () => {
  { const s0 = board.loadState(); s0.paused = Object.assign({}, s0.paused, { all: { at: new Date().toISOString() } }); board.saveState(s0); }
  await new Promise((r) => board.server.listen(0, '127.0.0.1', r));
  port = board.server.address().port;
  tok.des = board.auth.createSession('des', 'tunnel', true); tok.pla = board.auth.createSession('pla', 'tunnel', true);
  try {
    assert.deepEqual(board.memberRule('des'), { answers: 'own', approval: true, front: true }, '답하는 방은 own 으로 강제');
    for (let i = 0; i < 3; i++) {   // ① 프론트 일 → 바로(대기열) · 3회
      const r = await as('des', '/api/rooms', { project: 'demo', task: '버튼 배경색을 파랑으로 ' + i, queue: true });
      assert.equal(r[0], 200, JSON.stringify(r[1])); assert.ok(r[1].direct && !r[1].proposal, JSON.stringify(r[1]));
    }
    const q = board.loadState().queue.filter((x) => x.direct);
    assert.equal(q.length, 3); assert.deepEqual(q[0].direct.paths, ['frontend/src/**']); assert.equal(q[0].by.user, 'des');
    { const r = await as('des', '/api/rooms', { project: 'demo', task: '/개발완료', queue: true }); assert.ok(r[1].proposal || r[0] >= 400, '«/» 명령은 바로 진행 안 됨: ' + JSON.stringify(r)); assert.ok(!r[1].direct); }
    assert.ok((await as('pla', '/api/rooms', { project: 'demo', task: '배경색', queue: true }))[1].proposal, '기획자는 제안');
    // ② DB 칸 추가 — 넣을 때는 바로(누가 판정하지 않음). 방 안에서 범위 밖을 고치려 하면 훅이 거절(위 시험), 그 방이 넣는 일은 제안(아래)
    // ③ AI 방이 넣은 일 — 바로 진행 방(roomBy des)에서 → des 제안, 3회
    const st = board.loadState(); st.roomBy = { dd000001: { user: 'des', name: '디' } }; st.direct = { dd000001: { token: 'dtest', project: 'demo', user: 'des', name: '디', paths: ['frontend/src/**'], at: new Date().toISOString() } }; board.saveState(st);
    for (let i = 0; i < 3; i++) {
      const before = board.loadState().queue.length;
      const r = await as('agent', '/api/rooms', { project: 'demo', task: 'API 에 필드 추가 ' + i, queue: true, room: 'ownerroom' }, { 'x-test-room': 'dd000001' });
      assert.ok(r[1].proposal, JSON.stringify(r[1])); assert.equal(board.loadState().queue.length, before, '대기열 +0');
      assert.equal(board.loadState().proposals[r[1].proposal].by.user, 'des');
    }
    // 방을 못 찾았는데 이 솔루션에 살아 있는 바로 진행 방이 있으면 닫힌 쪽
    process.env.FAKE_AGENTS = JSON.stringify([{ id: 'dd000001', pid: 999999, sessionId: 'dd000001-x', cwd: P, kind: 'background', status: 'busy' }]); board.resetAgentsCache();
    assert.ok((await as('agent', '/api/rooms', { project: 'demo', task: '출처 모름', queue: true }, { 'x-test-room': '' }))[1].proposal);
    process.env.FAKE_AGENTS = '[]'; board.resetAgentsCache();
    // 사본 방(state.direct 에만 있고 roomBy 에 없음) → 그 사람 제안 (Fable 완료 검증 5)
    { const s3 = board.loadState(); s3.direct.cc000002 = Object.assign({}, s3.direct.dd000001, { copyOf: 'dd000001' }); board.saveState(s3); }
    assert.ok((await as('agent', '/api/rooms', { project: 'demo', task: '사본 방 후속', queue: true }, { 'x-test-room': 'cc000002' }))[1].proposal, '사본 방도 제안');
    // 그 팀원이 꺼졌으면 보통 AI 일로 흘리지 않고 403
    board.setTeamForTest({ approval: true, deployConfirm: ['demo'], frontPaths: { demo: ['frontend/src/**'] }, members: [{ user: 'des', name: '디', role: 'member', job: 'designer', projects: ['demo'], approval: 'front', active: false }] });
    assert.equal((await as('agent', '/api/rooms', { project: 'demo', task: '꺼진 사람 방 후속', queue: true }, { 'x-test-room': 'dd000001' }))[0], 403);
    board.setTeamForTest({ approval: true, memberAnswers: 'project', deployConfirm: ['demo'], frontPaths: { demo: ['frontend/src/**'] }, members: [{ user: 'des', name: '디', role: 'member', job: 'designer', projects: ['demo'], approval: 'front' }, { user: 'pla', name: '기', role: 'member', job: 'planner', projects: ['demo'] }] });
    // 바로 진행 방에서 갈라진 새 일(할 일 «다 했어요» 등)은 같은 범위·사람 (Fable 완료 검증 6)
    const inh = board.directInherit('dd000001');
    assert.deepEqual(inh.direct, { paths: ['frontend/src/**'] }); assert.equal(inh.by.user, 'des');
    assert.deepEqual(board.directInherit('ffffffff'), {});
    const own = await as('agent', '/api/rooms', { project: 'demo', task: '주인 방 후속 일', queue: true }, { 'x-test-room': 'aa000001' });
    assert.ok(!own[1].proposal, '주인이 연 방의 후속 일은 그대로 대기열');
    // 범위 목록·배포 전 확인이 없으면 바로 진행 안 됨
    board.setTeamForTest({ approval: true, deployConfirm: [], frontPaths: { demo: ['frontend/src/**'] }, members: [{ user: 'des', name: '디', role: 'member', job: 'designer', projects: ['demo'], approval: 'front' }] });
    assert.ok((await as('des', '/api/rooms', { project: 'demo', task: '배경색 b', queue: true }))[1].proposal, '배포 전 확인 꺼짐 → 제안');
    board.setTeamForTest({ approval: true, deployConfirm: ['demo'], frontPaths: {}, members: [{ user: 'des', name: '디', role: 'member', job: 'designer', projects: ['demo'], approval: 'front' }] });
    assert.ok((await as('des', '/api/rooms', { project: 'demo', task: '배경색 c', queue: true }))[1].proposal, '경로 목록 없음 → 제안');
    board.setTeamForTest({ approval: true, deployConfirm: ['demo'], frontPaths: { demo: ['frontend/src/**'] }, members: [{ user: 'des', name: '디', role: 'member', job: 'planner', projects: ['demo'], approval: 'front' }] });
    assert.deepEqual(board.memberRule('des'), { answers: 'own', approval: true }, '직무가 디자이너가 아니면 front 무시(승인 뒤)');
    assert.ok((await as('des', '/api/rooms', { project: 'demo', task: '배경색 d', queue: true }))[1].proposal);
    // 저장 — 디자이너 아닌 사람 front 거절 · AI 방은 팀 설정 못 바꿈
    const bad = { approval: true, deployConfirm: ['demo'], frontPaths: { demo: ['frontend/src/**'] }, members: [{ user: 'pla', name: '기', role: 'member', job: 'planner', projects: ['demo'], approval: 'front' }] };
    assert.equal((await as('owner', '/api/team', { team: bad }))[0], 400);
    assert.equal((await as('agent', '/api/team', { team: bad }))[0], 403);
    bad.members[0].job = 'designer';
    assert.equal((await as('owner', '/api/team', { team: bad }))[0], 200);
    const g = await as('owner', '/api/team');
    assert.deepEqual(g[1].team.frontPaths, { demo: ['frontend/src/**'] }); assert.ok(g[1].frontDeny.length > 5); assert.ok(Array.isArray(g[1].directRooms));
  } finally { board.server.closeAllConnections(); await new Promise((r) => board.server.close(r)); }
});

test('시작·재개 — 범위 훅을 --settings 로 붙이고 기록 · 재개 때 다시 붙임', async () => {
  board.setTeamForTest({ approval: true, deployConfirm: ['demo'], frontPaths: { demo: ['frontend/src/**'] }, members: [{ user: 'des', name: '디', role: 'member', job: 'designer', projects: ['demo'], approval: 'front' }] });
  const log = process.env.FAKE_BG_LOG; try { fs.unlinkSync(log); } catch (_) {}
  const st = board.loadState(); st.direct = {}; st.queue = [{ qid: 'qd1', project: 'demo', task: '버튼 색', title: '버튼 색', by: { role: 'member', job: 'designer', user: 'des', name: '디' }, direct: { paths: ['frontend/src/**'] }, createdAt: new Date().toISOString() }]; board.saveState(st);
  const proj = board.loadProjects().find((p) => p.key === 'demo');
  const r = await board.startQueuedNow(board.loadState().queue[0], proj);
  assert.ok(r.ok !== false, JSON.stringify(r));
  const a1 = JSON.parse(fs.readFileSync(log, 'utf8').trim().split('\n').pop());
  const si = a1.indexOf('--settings'); assert.ok(si > 0, JSON.stringify(a1));
  assert.match(a1[si + 1], /front-guard\.js/); assert.ok(a1.includes('--strict-mcp-config'));
  assert.match(a1[a1.length - 1], /\[바로 진행 — 디자이너\(프론트엔드\) 범위: frontend\/src\/\*\*/);
  const d = board.loadState().direct.deadbeef; assert.ok(d && d.token && d.user === 'des', JSON.stringify(board.loadState().direct));
  assert.ok(fs.existsSync(path.join(sb.dir, 'log', 'direct', d.token + '.json')));
  assert.equal((board.loadState().roomBy || {}).deadbeef.user, 'des', '그 사람이 답할 수 있게');
  // 재개 — 답 보내기 길(대기열 resumeSessionId)
  const s2 = board.loadState(); s2.queue = [{ qid: 'qd2', project: 'demo', task: '답', title: '답', resumeSessionId: 'deadbeef-0000-0000-0000-000000000000', createdAt: new Date().toISOString() }]; board.saveState(s2);
  await board.startQueuedNow(board.loadState().queue[0], proj);
  const a2 = JSON.parse(fs.readFileSync(log, 'utf8').trim().split('\n').pop());
  assert.ok(a2.includes('--resume') && a2.includes('--settings'), JSON.stringify(a2));
  assert.equal(a2[a2.indexOf('--settings') + 1], a1[si + 1], '같은 범위 파일');
  // 바로 진행 일은 다른 일과 묶이지 않음
  assert.equal(board.plainItem({ task: 'x', direct: { paths: [] } }), false);
});

test('끝난 뒤 판정 — 범위 밖 파일·DB 명령·훅 미검증 · 늘 «필요»', () => {
  const rv = require(path.join(sb.dir, 'review.js'));
  const tr = (edits) => { const f = path.join(sb.root, 'tr' + Math.random() + '.jsonl'); fs.writeFileSync(f, edits.map((e) => JSON.stringify({ message: { content: [{ type: 'tool_use', name: e[0], input: e[1] }] } })).join('\n')); return f; };
  const hl = path.join(sb.root, 'h.log'); fs.writeFileSync(hl, JSON.stringify({ sid: 'S1', tool: 'Edit', ok: true }) + '\n');
  const front = { paths: ['frontend/src/**'], hookLog: hl, sid: 'S1' };
  const g1 = rv.grade({ report: '✅', transcript: tr([['Edit', { file_path: path.join(P, 'frontend/src/App.vue') }]]), dir: P, paths: ['nothing/**'], front });
  assert.equal(g1.need, true); assert.deepEqual(g1.why, ['direct'], '범위 안이어도 늘 필요');
  const g2 = rv.grade({ report: '✅', transcript: tr([['Edit', { file_path: path.join(P, 'frontend/src/App.vue') }], ['Write', { file_path: path.join(P, 'backend/routes/api.js') }]]), dir: P, paths: ['nothing/**'], front });
  assert.equal(g2.why[0], 'out-of-scope:backend/routes/api.js');
  const g3 = rv.grade({ report: '✅', transcript: tr([['Bash', { command: 'mysql -e "ALTER TABLE a ADD b INT"' }]]), dir: P, paths: ['nothing/**'], front });
  assert.ok(g3.why.includes('out-of-scope:db-command'), JSON.stringify(g3));
  const g4 = rv.grade({ report: '✅', transcript: tr([['Edit', { file_path: path.join(P, 'frontend/src/App.vue') }]]), dir: P, paths: ['nothing/**'], front: Object.assign({}, front, { sid: 'OTHER' }) });
  assert.ok(g4.why.includes('direct-unverified'), '이 대화에 훅이 한 번도 안 걸림');
  const g5 = rv.grade({ report: '✅', transcript: null, dir: P, paths: ['nothing/**'], front });
  assert.ok(g5.why.includes('direct-unverified'));
  assert.equal(rv.grade({ report: '✅', transcript: tr([['Edit', { file_path: path.join(P, 'frontend/src/App.vue') }]]), dir: P, paths: ['nothing/**'] }).need, false, '바로 진행이 아니면 예전과 같음');
});

test('배포 전 확인 — 바로 진행 방은 확인 방식 auto·strict 여도 «필요» 로 목록에 남음', async () => {
  for (const mode of ['auto', 'strict']) {
    board.setTeamForTest({ approval: true, deployConfirm: ['demo'], review: { demo: mode }, frontPaths: { demo: ['frontend/src/**'] }, members: [{ user: 'des', name: '디', role: 'member', job: 'designer', projects: ['demo'], approval: 'front' }] });
    const st = board.loadState(); st.direct = { cafe0001: { token: 'dx', project: 'demo', user: 'des', paths: ['frontend/src/**'], at: new Date().toISOString() } };
    st.deployChecked = { 'cafe0001-1': { by: 'rev', at: new Date(Date.now() + 1000).toISOString(), level: 'mid' } }; st.deployConfirmSince = { demo: '2000-01-01T00:00:00Z' }; board.saveState(st);
    const bd = { rooms: [{ project: 'demo', kind: 'background', sessionId: 'cafe0001-1', id: 'cafe0001', name: '버튼', lastReport: '✅ 끝', lastReportAt: Date.now() - 1000 }], completed: [] };
    const out = board.uncheckedWork(bd, board.loadState(), 'demo');
    assert.equal(out.length, 1, mode); assert.equal(out[0].direct, true); assert.equal(out[0].need, true);
  }
  for (let i = 0; i < 40 && board.gradeJobs.size; i++) await new Promise((r) => setTimeout(r, 50));   // 뒤에서 도는 판정이 끝날 때까지(저장 묶음 1초)
  await new Promise((r) => setTimeout(r, 1200));
});
