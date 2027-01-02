'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadBoard } = require('./sandbox');
const ROOMS = 1500, DONE = 4000;   // 이 서버는 방 1,300개(목록에 남은 끝난 방 포함)·완료 3,300개 (2027-01)
const uuid = (p, i) => p + String(i).padStart(7, '0') + '-0000-4000-8000-000000000000';
const now = Date.now(), iso = (ms) => new Date(ms).toISOString();
const report = (i) => '✅ 완료 — 일 ' + i + '\n[반영] 끝남 — 개발서버\n' + Array.from({ length: 40 }, (_, k) => '- ' + k + '번 줄: 화면을 고치고 확인했습니다. 시험 ' + i + '/' + k + ' 통과, 아직 남은 것은 없습니다.').join('\n') + '\n확인할 곳\n- https://dev.demo.test/a/' + i + ' — 목록 보기';
const { board, sb } = loadBoard({ projects: undefined });
test.after(() => sb.cleanup());
const proj = path.join(sb.root, 'proj');
const PJ = path.join(sb.home, 'dev-server', 'projects.json');
fs.writeFileSync(PJ, JSON.stringify(JSON.parse(fs.readFileSync(PJ, 'utf8')).map((p) => Object.assign(p, { devUrl: 'https://dev.demo.test' }))));
fs.writeFileSync(path.join(proj, 'session-state.md'), '### 다음 할 일\n' + Array.from({ length: 40 }, (_, i) => '- 남은 일 가나다라 ' + i).join('\n') + '\n');
const agents = Array.from({ length: ROOMS }, (_, i) => ({ id: 'a' + String(i).padStart(7, '0'), sessionId: uuid('a', i), cwd: proj, name: '일 ' + i, kind: 'background', state: 'done', startedAt: now - 3600e3 * 5 }));
for (let i = 0; i < ROOMS; i++) {
  const f = board.transcriptPath(proj, uuid('a', i)); fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, [{ type: 'user', timestamp: iso(now - 4 * 3600e3), message: { role: 'user', content: '일 ' + i + ' 을 고쳐 줘' } }, { type: 'assistant', timestamp: iso(now - 3600e3), message: { role: 'assistant', content: [{ type: 'text', text: report(i) }] } }].map((x) => JSON.stringify(x)).join('\n') + '\n');
}
const AF = path.join(sb.root, 'agents.json'); fs.writeFileSync(AF, JSON.stringify(agents));   // 환경값으로는 너무 큼
fs.writeFileSync(path.join(sb.bin, 'claude'), '#!/bin/sh\n[ "$1" = agents ] && exec cat ' + AF + '\nexit 0\n', { mode: 0o755 });
const completed = {}, roomMeta = {}, browseJobs = {}, qStarted = {};
for (let i = 0; i < DONE; i++) completed[uuid('c', i)] = { sessionId: uuid('c', i), id: 'c' + String(i).padStart(7, '0'), name: '끝난 일 ' + i, project: 'demo', confirmedAt: iso(now - i * 60e3), report: report(i), links: [] };
for (let i = 0; i < 800; i++) roomMeta['c' + String(i).padStart(7, '0')] = { at: iso(now), rootTask: '고쳐 줘 '.repeat(200), tasks: [{ qid: 'q' + i, title: '일' }] };
for (const a of agents) roomMeta[a.id] = { at: iso(now), edited: true, rootTask: a.name + ' 을 고쳐 줘' };   // 이미 한 번 본 방 — 처음 보는 방은 한 번에 하나씩 기록(저장)한다
for (let i = 0; i < 800; i++) { browseJobs[uuid('c', i)] = { qid: 'b' + i, project: 'demo', at: iso(now - 3600e3), kind: 'check', n: 1, fp: 'x' }; qStarted['b' + i] = { id: 'c' + String(i + 800).padStart(7, '0'), at: iso(now - 3600e3) }; }
const queue = Array.from({ length: 50 }, (_, i) => ({ qid: 'w' + i, project: 'demo', task: '문구를 고쳐 줘 '.repeat(100), title: '기다리는 일 ' + i, createdAt: iso(now - i * 1000), by: 'x' }));
fs.writeFileSync(path.join(sb.dir, 'state.json'), JSON.stringify({ completed, roomMeta, browseJobs, qStarted, queue, setup: { doneAt: 'z' }, applySince: iso(now - 30 * 864e5), paused: { all: { at: iso(now) } } }));

/** fn 이 도는 동안 한 번에 이어진 계산 중 가장 긴 것(ms · 다른 프로그램 때문에 느려지지 않게 이 프로세스가 쓴 CPU 시간으로) */
async function longest(fn) {
  let max = 0, on = true, c = process.cpuUsage(), t = performance.now();
  const beat = () => { const c2 = process.cpuUsage(c), w = performance.now() - t; max = Math.max(max, Math.min(w, (c2.user + c2.system) / 1000)); c = process.cpuUsage(); t = performance.now(); if (on) setImmediate(beat); };
  setImmediate(beat); await fn(); on = false; await new Promise((r) => setImmediate(r)); return max;
}

test('방 1,500개·완료 4,000개여도 이어진 계산이 짧다 · 방·완료·할 일은 그대로 나온다', async () => {
  const first = await board.buildBoard();   // 첫 번은 대화 기록·보고 읽기
  assert.equal(first.rooms.length, ROOMS); assert.equal(first.completed.length, DONE); assert.equal(first.completed[0].name, '끝난 일 0');
  assert.equal(first.projects.find((p) => p.key === 'demo').pending.length, 15);   // 작업기록 할 일은 15개까지
  const runs = [];
  for (let i = 0; i < 3; i++) { board.boardStale(); runs.push(Math.round(await longest(() => board.buildBoard()))); }
  const best = Math.min(...runs); console.log('longest sync ms', runs.join(' '));
  // 이 서버 67~120ms · 고치기 전 520~580ms — 느린 서버에서 업데이트를 막지 않게 넉넉히
  assert.ok(best < 300, '가장 긴 구간 ' + runs.join('/') + 'ms — buildBoard0 에 오래 도는 계산이 들어왔는지 볼 것');
});

test('바뀐 것이 없으면 다시 만들지 않고, 같이 물으면 한 번만 만든다', async () => {
  let a, b; for (let i = 0; i < 8; i++) { a = await board.buildBoard(); b = await board.buildBoard(); if (a === b) break; await new Promise((r) => setTimeout(r, 300)); }   // 켜진 직후 뒤에서 도는 확인(설정·백업)이 끝날 때까지
  assert.equal(a, b);
  board.boardStale(); const [c, d] = await Promise.all([board.buildBoard(), board.buildBoard()]); assert.equal(c, d); assert.notEqual(a, c);
});

test('기억해 둔 판정을 부른 쪽이 고쳐도 다음 답은 그대로', () => {
  const A = require(path.join(sb.dir, 'apply.js')), F = require(path.join(sb.dir, 'finish-marks.js'));
  const r = '✅ 완료\n[남은 일] 둘째 → 넘김: abcd1234\n[단계 1/3] 다음: 다음 일\n아래 명령을 서버 창에 붙여 넣어 주세요\n! ls /x\n';
  const x = A.read(r), y = F.parseMarks(r), x0 = JSON.stringify(x), y0 = JSON.stringify(y);
  x.cmds.push('z'); x.mark = 'q'; y.leftIds[0].push('z'); y.stage.n = 9;
  assert.equal(JSON.stringify(A.read(r)), x0); assert.equal(JSON.stringify(F.parseMarks(r)), y0);
});
