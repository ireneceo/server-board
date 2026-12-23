// 🧪 묶음 검증 «준비 맡기기» — projects.json 에 안 적힌 서버에서도 줄이 보이고, 상황판에서 준비 → 켬까지
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { execFileSync } = require('child_process');
const { loadBoard } = require('./sandbox');

const { board, sb } = loadBoard();
test.after(() => { try { board.server.close(); } catch (_) {} sb.cleanup(); });
const dir = path.join(sb.root, 'proj');
fs.mkdirSync(dir, { recursive: true });
const proj = { key: 'demo', name: 'Demo', dir, stateFile: 'session-state.md' };   // verifySplit 칸 없음 = 업데이트만 한 서버
fs.writeFileSync(path.join(sb.home, 'dev-server', 'projects.json'), JSON.stringify([proj]));
const req = (p, body, sock) => new Promise((ok, no) => {
  const r = http.request({ host: '127.0.0.1', port: board.server.address().port, path: p, method: body ? 'POST' : 'GET', agent: false, headers: { 'x-test-sock': sock || 'terminal', host: 'localhost:8800', origin: 'http://localhost:8800', 'content-type': 'application/json' } },
    (x) => { let d = ''; x.on('data', (c) => (d += c)); x.on('end', () => { let j = {}; try { j = JSON.parse(d); } catch (_) {} ok({ code: x.statusCode, j }); }); });
  r.on('error', no); r.end(body ? JSON.stringify(body) : undefined);
});
const view = (rooms) => board.verifyView(board.loadState(), proj, rooms || []);

test('등록 안 한 솔루션 — 줄이 보임 · 준비 맡기기 → 파일이 생기면 켤 수 있음', async () => {
  await new Promise((r) => board.server.listen(0, '127.0.0.1', r));
  const d = await board.buildBoard(); const pv = d.projects.find((p) => p.key === 'demo').verify;
  assert.ok(pv, '카드에 «검증» 줄 자료가 있음'); assert.equal(pv.ready, false); assert.equal(pv.err, 'noconf');
  assert.equal(board.verifyView(board.loadState(), { key: 'server', dir: sb.root }, []), undefined, '상황판 자신은 안 보임');
  await req('/api/board');
  assert.equal((await req('/api/verify-setup', { project: 'demo' }, 'agent')).code, 403, '작업방은 못 누름');
  let r = await req('/api/verify-setup', { project: 'demo' }); assert.equal(r.code, 409); assert.match(r.j.message, /git/);
  const git = (...a) => execFileSync('git', ['-C', dir].concat(a), { encoding: 'utf8' }).trim();
  git('init', '-q'); git('config', 'user.email', 't@t'); git('config', 'user.name', 't'); fs.writeFileSync(path.join(dir, 'a.js'), '1'); git('add', '-A'); git('commit', '-qm', 'a');
  await req('/api/board');
  r = await req('/api/verify-setup', { project: 'demo' }); assert.equal(r.code, 200, JSON.stringify(r.j));
  const q = board.loadState().queue.find((x) => x.ref === 'verify-setup:demo'); assert.ok(q);
  assert.ok(q.task.includes(path.join(dir, 'scripts/verify-split.json'))); assert.match(q.task, /nowPaths/); assert.match(q.task, /켜지 않는다/);
  assert.equal(view().setup.making, 'queue');
  await req('/api/board'); assert.equal((await req('/api/verify-setup', { project: 'demo' })).code, 409, '겹침');
  assert.equal((await req('/api/verify-split', { project: 'demo', on: true })).code, 409, '준비 전에는 못 켬');

  // 대기열에서 «우선 실행» 으로 바로 시작해도 «하는 중» (Fable 공개 판정 0.6.89 메모 1)
  r = await req('/api/rooms', { project: 'demo', qid: q.qid, confirm: true }); assert.equal(r.code, 200, JSON.stringify(r.j));
  assert.equal((board.loadState().qStarted[q.qid] || {}).id, 'deadbeef'); assert.equal(view().setup.making, 'room');

  // 방이 맡음 → 하는 중 · 끝났는데 파일 없음 → 다시 맡길 수 있음
  const s = board.loadState(); s.queue = []; s.qStarted = { [q.qid]: { id: 'abcd1234', at: new Date().toISOString() } }; board.saveState(s);
  assert.equal(view().setup.making, 'room', '목록에 잡히기 전');
  assert.equal(view([{ id: 'abcd1234', alive: true, status: { code: 'working' } }]).setup.room, 'abcd1234');
  assert.equal(view([{ id: 'abcd1234', alive: true, status: { code: 'done' } }]).setup.ended, true);

  // 준비 글에 적힌 확인 명령이 그대로 돌아감
  fs.mkdirSync(path.join(dir, 'scripts')); const f = path.join(dir, 'scripts/verify-split.json');
  const cmd = q.task.match(/`(node -e [^`]+)`/)[1];
  fs.writeFileSync(f, '{"paths":["src"]}'); assert.equal(view().err, 'fields'); assert.match(execFileSync('sh', ['-c', cmd], { encoding: 'utf8' }), /ok: false/);
  fs.writeFileSync(f, JSON.stringify({ paths: ['.'].concat('scripts'), nowPaths: ['auth'], fastNote: '빌드', batch: '전체' }));
  assert.match(execFileSync('sh', ['-c', cmd], { encoding: 'utf8' }), /ok: true/);
  assert.equal(view().ready, true); assert.equal(view().setup, undefined); assert.equal(view().on, false, '저절로 켜지지 않음');
  await req('/api/board'); assert.equal((await req('/api/verify-setup', { project: 'demo' })).code, 409, '이미 준비됨');
  r = await req('/api/verify-split', { project: 'demo', on: true }); assert.equal(r.code, 200, JSON.stringify(r.j)); assert.equal(view().on, true);
});
