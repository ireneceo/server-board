// 📊 개발 진행 — progress.json 읽기 · 커밋 근거 없는 «다 함» 안 셈 · 범위 미정 · 오래됨 · 계획 묶음 = 기계 확인 · 팀원에겐 계획 묶음 숨김
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { loadBoard } = require('./sandbox');

const { board, sb } = loadBoard();
test.after(() => sb.cleanup());
const PGV = require(path.join(sb.root, 'board', 'progress.js'));
const repo = path.join(sb.root, 'pgv');
const proj = { key: 'pgv', name: 'P', dir: repo };
const env = Object.assign({}, process.env, { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' });
execFileSync('git', ['init', '-q', repo]);
fs.writeFileSync(path.join(repo, 'a.txt'), '1');
execFileSync('git', ['-C', repo, 'add', '-A'], { env }); execFileSync('git', ['-C', repo, 'commit', '-q', '-m', 'x'], { env });
const head = execFileSync('git', ['-C', repo, 'rev-parse', 'HEAD']).toString().trim();
const put = (o) => { fs.mkdirSync(path.join(repo, '.claude'), { recursive: true }); fs.writeFileSync(path.join(repo, '.claude', 'progress.json'), typeof o === 'string' ? o : JSON.stringify(o)); PGV._cache.clear(); };

test('파일 없고 계획 없음 → none', () => {
  PGV._cache.clear();
  assert.deepEqual(PGV.view(proj, []), { none: true });
});

test('방이 적은 묶음 — 실제 커밋만 셈 · 범위 미정 · 이슈 3개 · 묶음 3개', () => {
  put({ updatedAt: '2026-11-30', now: '결제 연동 2단계', issues: ['a', 'b', 'c', 'd'], tracks: [
    { name: '결제', doc: 'docs/PAY.md', steps: [{ title: '1', done: true, commit: head.slice(0, 8) }, { title: '2', done: true, commit: 'deadbeefdeadbeef' }, { title: '3', done: true }, { title: '4', done: false }] },
    { name: '범위 없음', doc: '../etc/passwd' },
    { name: 'c', steps: [] }, { name: '넷째', steps: [] },
  ] });
  const v = PGV.view(proj, [], Date.parse('2026-12-01T00:00:00Z'));
  assert.equal(v.now, '결제 연동 2단계');
  assert.deepEqual(v.issues, ['a', 'b', 'c']);
  assert.equal(v.tracks.length, 3);
  const t = v.tracks[0];
  assert.equal(t.kind, 'self'); assert.equal(t.done, 1); assert.equal(t.total, 4); assert.equal(t.uncounted, 2); assert.equal(t.next, '2'); assert.equal(t.doc, 'docs/PAY.md');
  assert.equal(v.tracks[1].total, null); assert.equal(v.tracks[1].doc, null);   // 밖 경로 버림 · 범위 미정
  assert.equal(v.stale, false); assert.equal(v.ageDays, 1);
});

test('14일 넘으면 오래됨 · 깨진 파일은 err · 너무 큰 파일 거절', () => {
  put({ updatedAt: '2026-11-01', tracks: [] });
  assert.equal(PGV.view(proj, [], Date.parse('2026-11-30T00:00:00Z')).stale, true);
  put('{ 깨짐');
  assert.match(PGV.view(proj, []).err, /JSON/);
  put('x'.repeat(70 * 1024));
  assert.match(PGV.view(proj, []).err, /큼/);
});

test('개발 계획 = 기계 확인 묶음 · 맨 앞', () => {
  put({ updatedAt: '2026-11-30', tracks: [{ name: 's', steps: [{ title: 'x', done: false }] }] });
  const v = PGV.view(proj, [{ title: '목록·상세', doc: 'docs/d.md', status: 'running', steps: [{ title: '목록', state: 'passed' }, { title: '상세', state: 'running' }, { title: '끝', state: 'todo' }] }]);
  assert.equal(v.tracks[0].kind, 'machine'); assert.equal(v.tracks[0].done, 1); assert.equal(v.tracks[0].total, 3); assert.equal(v.tracks[0].next, '상세');
  assert.equal(v.tracks[1].kind, 'self');
});

test('팀원 화면에는 계획 묶음을 뺌', () => {
  const out = board.scopeBoard({ programs: [{ pid: 'g1' }], rooms: [], projects: [{ key: 'pgv', progress: { tracks: [{ kind: 'machine' }, { kind: 'self' }] } }] }, { role: 'member', user: 'm1', projects: ['*'] });
  assert.deepEqual(out.programs, []);
  assert.deepEqual(out.projects[0].progress.tracks.map((t) => t.kind), ['self']);
});
