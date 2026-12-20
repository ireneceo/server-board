'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadBoard, makeSandbox } = require('./sandbox');

const tmp = makeSandbox(); const projDir = path.join(tmp.root, 'pq'); fs.mkdirSync(path.join(projDir, 'scripts'), { recursive: true });
const CODE = path.join(tmp.root, 'code'), CALLS = path.join(tmp.root, 'calls');
fs.writeFileSync(path.join(projDir, 'scripts', 'supply.js'),
  `const fs=require('fs');fs.appendFileSync(${JSON.stringify(CALLS)}, process.argv.slice(2).join(' ')+'\\n');const c=Number(fs.readFileSync(${JSON.stringify(CODE)},'utf8'));` +
  `if(c===0)console.log('열기: 주간 계획 (KST 2026-12-20 21:00)\\n둘째 줄');else if(c===3)console.log('안 염: 계획 시각 아님');else console.error('실패: fetch failed');process.exit(c);`);
const KEY = path.join(tmp.root, 'key.json');
const { board, sb } = loadBoard({ projects: [
  { key: 'pq', name: 'PQ', dir: projDir, stateFile: 'session-state.md', dueProbe: { name: 'SNS 콘텐츠 계획', script: 'scripts/supply.js', args: ['due'], needFile: KEY, needHint: '열쇠 넣기', guide: 'README.md', section: '계획 방 한 바퀴' } },
  { key: 'bad', name: 'Bad', dir: projDir, stateFile: 'session-state.md', dueProbe: { script: '../x.js' } },
] });
test.after(() => { sb.cleanup(); tmp.cleanup(); });
const DPB = require(path.join(sb.dir, 'due-probe.js'));
const Q = () => board.loadState().queue.filter((q) => q.project === 'pq');
const calls = () => { try { return fs.readFileSync(CALLS, 'utf8').trim().split('\n').filter(Boolean).length; } catch (_) { return 0; } };
const rec = () => (board.loadState().dueProbe || {}).pq || {};
const newHour = () => { const st = board.loadState(); if (st.dueProbe && st.dueProbe.pq) st.dueProbe.pq.slot = 'old'; board.saveState(st); };

test('설정 검사 — 폴더 밖 스크립트 거절', () => {
  assert.equal(DPB.conf({ key: 'x', dir: '/a', dueProbe: { script: '../x.js' } }, '/h'), null);
  assert.equal(DPB.conf({ key: 'x', dir: '/a', dueProbe: { script: 's.js', args: ['a b'] } }, '/h'), null);
  assert.equal(DPB.conf({ key: 'x', dir: '/a', dueProbe: { script: 's.js', needFile: '~/k.json' } }, '/h').needFile, '/h/k.json');
});

test('열쇠 기다림 → 0 → 3 → 1 → 같은 시간 한 번', async () => {
  // 열쇠 없음 — 명령을 부르지 않고 «열쇠 기다림»
  fs.writeFileSync(CODE, '0');
  await board.dueProbeTick();
  assert.equal(calls(), 0); assert.equal(rec().state, 'waitkey'); assert.equal(Q().length, 0);
  assert.equal((await board.buildBoard()).projects.find((p) => p.key === 'pq').dueProbe.state, 'waitkey');
  await board.dueProbeTick(); assert.equal(calls(), 0);
  // 열쇠가 들어오면 같은 시간 안에도 바로 부름 → 0 = 일 하나
  fs.writeFileSync(KEY, '{}');
  await board.dueProbeTick();
  assert.equal(calls(), 1); assert.equal(rec().state, 'open'); assert.equal(Q().length, 1);
  const q = Q()[0];
  assert.equal(q.ref, 'dueprobe:pq');
  assert.match(q.task, /이유: 열기: 주간 계획/); assert.doesNotMatch(q.task, /둘째 줄/);
  assert.match(q.task, /README\.md` 의 «계획 방 한 바퀴»/); assert.match(q.task, /운영 배포·코드 수정·커밋은 하지 않는다/);
  // 같은 시간 — 다시 부르지 않음
  await board.dueProbeTick(); assert.equal(calls(), 1);
  // 다음 시간 0 이어도 대기 중인 같은 일이 있으면 또 안 넣음
  newHour(); await board.dueProbeTick(); assert.equal(calls(), 2); assert.equal(Q().length, 1);
  // 3 = 아무것도
  { const st = board.loadState(); st.queue = []; board.saveState(st); }
  fs.writeFileSync(CODE, '3'); newHour(); await board.dueProbeTick();
  assert.equal(calls(), 3); assert.equal(rec().state, 'quiet'); assert.equal(Q().length, 0); assert.ok(rec().openAt);
  // 1 = 빨강(stderr 마지막 줄) · 다음 시간 또 실패면 실패 시작 그대로
  fs.writeFileSync(CODE, '1'); newHour(); await board.dueProbeTick();
  assert.equal(rec().state, 'err'); assert.match(rec().line, /fetch failed/); const since = rec().errSince; assert.ok(since);
  newHour(); await board.dueProbeTick(); assert.equal(rec().errSince, since);
  const v = (await board.buildBoard()).projects.find((p) => p.key === 'pq').dueProbe;
  assert.equal(v.state, 'err'); assert.equal(v.name, 'SNS 콘텐츠 계획');
  // 나으면 빨강 빠짐
  fs.writeFileSync(CODE, '3'); newHour(); await board.dueProbeTick();
  assert.equal(rec().state, 'quiet'); assert.equal(rec().errSince, undefined);
  // 잘못된 설정의 솔루션은 카드에 없음
  assert.equal((await board.buildBoard()).projects.find((p) => p.key === 'bad').dueProbe, null);
});
