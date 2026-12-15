// 메모리 자리표 줄에 선 방 — «멈춘 것 같음» 이 아니라 «🧱 메모리 차례 기다림 · 앞: …» · 자동 점검이 깨우지 않음
//
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { loadBoard } = require('./sandbox');

const { board, sb } = loadBoard();
const slotDir = path.join(sb.root, 'mem-slot-w');
fs.mkdirSync(slotDir, { recursive: true });
process.env.MEM_SLOT_DIR = slotDir;
const kid = spawn('sleep', ['30'], { stdio: 'ignore' });
const other = spawn('sleep', ['30'], { stdio: 'ignore' });   // 형제 — 조상 아님
const SID = '3565194e-3c4b-4f03-a947-31a546af1da5';
const detached = spawn('sleep', ['30'], { stdio: 'ignore', detached: true, env: { ...process.env, CLAUDE_CODE_SESSION_ID: SID } });   // 방에서 떨어져 나간 백그라운드 명령
test.after(() => { try { kid.kill(); other.kill(); detached.kill(); } catch (_) { /* 끝남 */ } delete process.env.MEM_SLOT_DIR; sb.cleanup(); });

test('방 아래 프로세스가 줄에 서 있으면 찾고, 앞에 자리 잡은 작업(양보 표시)을 보인다', () => {
  const now = Date.now(), t = Math.round(now / 1000);
  fs.writeFileSync(path.join(slotDir, '0000000001.999999'), `run workapp-chrome 2000 ${t - 2400} 2600 - 0 low\n`);
  fs.writeFileSync(path.join(slotDir, '0000000002.' + kid.pid), `wait workapp-build 3600 ${t - 1500} 4680 - 0 -\n`);
  const m = board.memSlotWaitOf({ pid: process.pid }, now);
  assert.ok(m, '줄에 선 빌드를 못 찾음');
  assert.equal(m.name, 'workapp-build');
  assert.equal(Math.round(m.waitS / 60), 25);
  assert.deepEqual(m.ahead.map((x) => [x.name, x.low]), [['workapp-chrome', true]]);
  const txt = board.memSlotWaitText(m);
  assert.match(txt, /메모리 차례 기다림: workapp-build \(25분째\) — 앞: workapp-chrome\(양보\) 40분째/);
});

test('다른 방(조상이 아님)·옛 7칸 자리 파일', () => {
  const now = Date.now(), t = Math.round(now / 1000);
  assert.equal(board.memSlotWaitOf({ pid: other.pid }, now), null);
  assert.equal(board.memSlotWaitOf({}, now), null);
  fs.writeFileSync(path.join(slotDir, '0000000001.999999'), `run workapp-chrome 2000 ${t - 60} 2600 - 0\n`);   // 예전 mem-slot 이 쓴 줄(양보 칸 없음)
  const m = board.memSlotWaitOf({ pid: process.pid }, now);
  assert.equal(m.ahead[0].low, false);
});

test('방 프로세스에서 떨어져 나간 명령도 방 번호(CLAUDE_CODE_SESSION_ID)로 찾는다', () => {
  const now = Date.now(), t = Math.round(now / 1000);
  for (const f of fs.readdirSync(slotDir)) fs.unlinkSync(path.join(slotDir, f));
  fs.writeFileSync(path.join(slotDir, '0000000003.' + detached.pid), `wait workapp-build 3600 ${t - 600} 4680 - 0 -\n`);
  assert.equal(board.memSlotWaitOf({ pid: other.pid, sessionId: SID }, now).name, 'workapp-build');
  assert.equal(board.memSlotWaitOf({ pid: other.pid, sessionId: 'ffffffff-3c4b-4f03-a947-31a546af1da5' }, now), null);
});
