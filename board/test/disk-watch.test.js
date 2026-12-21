'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadBoard } = require('./sandbox');

const { board, sb } = loadBoard({ projects: [{ key: 'server', name: 'Server', dir: '/tmp', stateFile: 'session-state.md' }] });
test.after(() => { sb.cleanup(); });
const DW = require(path.join(sb.dir, 'disk-watch.js'));
const G = 1073741824;
const disk = (pct) => () => [{ dev: 7, paths: ['/', '/var/lib/mysql'], pct, used: pct * 2 * G, avail: (100 - pct) * 2 * G, size: 200 * G }];
const DU = '1048576\t/opt/studyapp\n31457280\t/opt/workapp\n52428800\t/home/owner\n104857600\t/\n';
const mine = () => Object.values(board.loadState().asks).filter((a) => a.diskWatch === 7);

test('단계·여유 계산', () => {
  assert.equal(DW.levelOf(79.9), 'none'); assert.equal(DW.levelOf(80), 'warn'); assert.equal(DW.levelOf(91), 'crit'); assert.equal(DW.levelOf(96), 'full');
  assert.equal(DW.decide({}, 85).act, 'post');
  assert.equal(DW.decide({ fired: 'warn' }, 88).act, 'none');
  assert.equal(DW.decide({ fired: 'warn' }, 79).act, 'none');   // 78~80 — 그대로
  assert.equal(DW.decide({ fired: 'warn' }, 77).act, 'clear');
  assert.equal(DW.decide({ fired: 'warn' }, 92).level, 'crit');
});

test('큰 곳 — 2단 경로 위 5개 · 읽을 수 없는 몫', () => {
  const b = DW.bigList(DU, 128 * G);
  assert.deepEqual(b.list.map((x) => x.path), ['/home/owner', '/opt/workapp', '/opt/studyapp']);
  assert.equal(Math.round(b.hidden / G), 28);
  const t = DW.askText((k) => k, { paths: ['/', '/var/lib/mysql'], pct: 85, avail: 30 * G, size: 200 * G }, 'warn', b);
  assert.match(t.title, /디스크 85% — 주의/); assert.match(t.question, /읽을 수 없는 곳.*28G/); assert.match(t.question, /\*\*.*\?\*\*/);
});

test('80% 올림 → 같은 단계 또 안 올림(지워도) → 90% 새로 → 78% 밑 빠짐', async () => {
  let r = await board.diskTick({ measure: disk(60), du: async () => DU });
  assert.equal(r.act, 'none'); assert.equal(mine().length, 0);
  r = await board.diskTick({ measure: disk(83), du: async () => DU });
  assert.equal(r.act, 'post'); assert.equal(mine().length, 1); assert.match(mine()[0].title, /83% — 주의/); assert.equal(mine()[0].project, 'server');
  { const st = board.loadState(); for (const a of mine()) delete st.asks[a.aid]; board.saveState(st); }
  r = await board.diskTick({ measure: disk(86), du: async () => DU });
  assert.equal(r.act, 'none'); assert.equal(mine().length, 0);
  // 90% — 더 강하게 새로(du 실패여도 올림)
  r = await board.diskTick({ measure: disk(91), du: async () => null });
  assert.equal(r.act, 'post'); assert.equal(mine().length, 1); assert.match(mine()[0].title, /91% — 위험/); assert.match(mine()[0].question, /못 셈/);
  r = await board.diskTick({ measure: disk(92), du: async () => DU });
  assert.equal(mine().length, 1);
  // 내려가면 저절로 빠짐 · 기록도 지움(다시 오르면 새로)
  r = await board.diskTick({ measure: disk(70), du: async () => DU });
  assert.equal(r.act, 'clear'); assert.equal(mine().length, 0); assert.equal((board.loadState().diskWatch || {})[7], undefined);
  r = await board.diskTick({ measure: disk(81), du: async () => DU });
  assert.equal(r.act, 'post'); assert.equal(mine().length, 1);
});

test('맨 위 목록에 보임', () => {
  const asks = board.collectAsks(board.loadProjects(), [], board.loadState(), {});
  assert.ok(asks.some((a) => /디스크 81%/.test(a.title || '')));
});
