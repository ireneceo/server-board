// 정찰 방 «덤» — 메모리로 더 열 수 있는 방 수
//   바닥 3.9GB(가장 큰 빌드 3.6GB + 0.3GB) 를 남기고 정찰 방 0.4GB 씩 · 빌드 중·자리표 2분 넘게 줄·부하 3 이상이면 안 엶 · 다른 솔루션이 일해도 엶
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadBoard } = require('./sandbox');

const { board, sb } = loadBoard();
const slotDir = path.join(sb.root, 'mem-slot');
fs.mkdirSync(slotDir, { recursive: true });
process.env.MEM_SLOT_DIR = slotDir;
process.env.BOARD_TEST_LOAD = '0.5';
test.after(() => { delete process.env.MEM_SLOT_DIR; delete process.env.BOARD_TEST_MEM_MB; delete process.env.BOARD_TEST_LOAD; sb.cleanup(); });

// 정찰 장치가 들어간 솔루션 폴더
const dir = path.join(sb.root, 'solA');
fs.mkdirSync(path.join(dir, '.claude', 'hooks'), { recursive: true });
fs.writeFileSync(path.join(dir, '.claude', 'hooks', 'scout-guard.sh'), '#!/bin/sh\n');
fs.writeFileSync(path.join(dir, '.claude', 'settings.json'), '{"hooks":{"x":"scout-guard.sh"}}');
const proj = { key: 'a', name: 'A', dir, scout: 2 };
const other = { key: 'b', name: 'B', dir: path.join(sb.root, 'solB') };
const now = Date.now();
const editing = { project: 'a', kind: 'background', alive: true, turnOpen: true, idle: false, name: '고치는 중', id: 'r1', startedAt: now - 60000 };
const otherBusy = { project: 'b', kind: 'background', alive: true, turnOpen: true, idle: false, name: 'B 일', id: 'r2', startedAt: now - 60000 };
const st = () => ({ queue: [{ qid: 'q1', project: 'a', task: 'x' }, { qid: 'q2', project: 'b', task: 'y' }], paused: {} });
const block = (rooms) => board.scoutBlock({ rooms }, [proj, other], proj, st(), now);
const slot = (name, state, ageS) => fs.writeFileSync(path.join(slotDir, '000000000' + Math.floor(Math.random() * 9) + '.' + (1000 + Math.floor(Math.random() * 9000))), `${state} ${name} 3600 ${Math.floor(now / 1000) - ageS} 4680 - 1\n`);
const clearSlots = () => { for (const f of fs.readdirSync(slotDir)) fs.unlinkSync(path.join(slotDir, f)); };

test('덤 수 — 3.8GB 0 · 4.4GB 1 · 4.5GB 1 · 4.7GB 2 · 5.1GB 3 · 5.2GB 3', () => {
  assert.deepEqual([3800, 4400, 4500, 4700, 5100, 5200].map((m) => board.extraRooms(m, 400)), [0, 1, 1, 2, 3, 3]);
});

test('메모리 — 3.8GB 는 막고 4.4GB 는 엶 · 다른 솔루션이 일해도 엶(전 규칙 뺌)', () => {
  clearSlots();
  process.env.BOARD_TEST_MEM_MB = '3800';
  assert.match(String(block([editing, otherBusy])), /빌드 자리|nothing left/);
  process.env.BOARD_TEST_MEM_MB = '4400';
  assert.equal(block([editing, otherBusy]), null);
});

test('빌드 중(자리표 run) · 2분 넘게 줄 선 작업 · 서버 전체 5개면 안 엶 · 고치는 자리가 비면 free', () => {
  process.env.BOARD_TEST_MEM_MB = '5200';
  clearSlots(); slot('workapp-build', 'run', 30);
  assert.match(String(block([editing])), /빌드|build/);
  clearSlots(); slot('workapp-chrome', 'wait', 150);
  assert.match(String(block([editing])), /줄|waited/);
  clearSlots(); slot('workapp-chrome', 'wait', 30);
  assert.equal(block([editing]), null);
  clearSlots();
  const five = [editing].concat([1, 2, 3, 4].map((i) => ({ ...otherBusy, id: 'x' + i })));
  assert.match(String(block(five)), /5/);
  assert.equal(block([]), 'free');
});

test('솔루션별 정찰 수 상한은 그대로(2)', () => {
  process.env.BOARD_TEST_MEM_MB = '5200';
  const sc = (i) => ({ project: 'a', kind: 'background', alive: true, turnOpen: true, idle: false, name: '[정찰] ' + i, id: 's' + i, startedAt: now });
  assert.match(String(block([editing, sc(1), sc(2)])), /정찰 방 2개|2 scout/);
});

test('CPU 부하 3 이상이면 안 엶', () => {
  process.env.BOARD_TEST_MEM_MB = '5200'; process.env.BOARD_TEST_LOAD = '3.2';
  assert.match(String(block([editing])), /부하|load/);
  process.env.BOARD_TEST_LOAD = '0.5';
});
