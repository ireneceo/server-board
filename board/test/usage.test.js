// Claude Code 사용량 — 대화 기록에서 쓴 양 세기(같은 응답 한 번만 · 새로 붙은 부분만 · 8일 넘은 것 버림 · 솔루션 나눔) · 공식 사용량 모양 · 주인만
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const U = require('../usage');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-'));
test.after(() => fs.rmSync(root, { recursive: true, force: true }));
const T0 = Date.parse('2026-12-15T10:00:00Z');
const line = (id, req, ts, u, model = 'claude-opus-5-5') => JSON.stringify({ type: 'assistant', timestamp: new Date(ts).toISOString(), requestId: req, message: { id, model, usage: u } }) + '\n';
const u1 = { input_tokens: 10, cache_creation_input_tokens: 100, cache_read_input_tokens: 1000, output_tokens: 5 };

test('같은 응답 여러 줄은 한 번 · 솔루션 나눔 · 새로 붙은 부분만 · 오래된 것 빼기', async () => {
  const pq = path.join(root, '-opt-workapp'), sv = path.join(root, '-home-owner-dev-server'), sub = path.join(sv, 'abc', 'subagents');
  fs.mkdirSync(pq, { recursive: true }); fs.mkdirSync(sub, { recursive: true });
  fs.writeFileSync(path.join(pq, 'a.jsonl'), line('m1', 'r1', T0 - 60e3, u1) + line('m1', 'r1', T0 - 60e3, u1) + '{"type":"user","message":{"content":"output_tokens"}}\n' + line('m2', 'r2', T0 - 6 * 3600e3, u1) + line('m0', 'r0', T0 - 9 * 24 * 3600e3, u1));
  fs.writeFileSync(path.join(sub, 'agent-x.jsonl'), line('m3', 'r3', T0 - 120e3, u1, 'claude-haiku-5-5'));
  let now = T0;
  const s = U.make({ root, projOf: U.projMapper([{ key: 'workapp', dir: '/opt/workapp' }, { key: 'server', dir: '/home/owner/dev-server' }]), now: () => now });
  await s.scan();
  let v = s.view(T0 - 10 * 3600e3);
  assert.equal(v.ready, true);
  assert.equal(v.win.h5.n, 2, '5시간 — m1 한 번 + 부 에이전트 m3');
  assert.equal(v.win.h5.out, 10);
  assert.equal(v.win.today.n, 3);
  assert.equal(v.win.d7.n, 3, '9일 전 것은 안 셈');
  assert.deepEqual(v.win.h5.byProj.map((r) => r.key).sort(), ['workapp', 'server'].sort());   // 공개판은 이름이 바뀌어도 순서 무관
  assert.deepEqual(v.win.h5.byModel.map((r) => r.key).sort(), ['haiku-5-5', 'opus-5-5']);
  // 반쯤 쓰인 줄 → 다음 차례에 이어 읽음
  const half = line('m4', 'r4', T0, u1);
  fs.appendFileSync(path.join(pq, 'a.jsonl'), half.slice(0, 40));
  await s.scan(); assert.equal(s.view(0).win.h5.n, 2);
  fs.appendFileSync(path.join(pq, 'a.jsonl'), half.slice(40));
  await s.scan(); v = s.view(0);
  assert.equal(v.win.h5.n, 3);
  assert.equal(v.win.h5.inp + v.win.h5.cc, 330); assert.equal(v.win.h5.cr, 3000);
  // 시간이 지나면 5시간 창에서 빠짐
  now = T0 + 6 * 3600e3; await s.scan();
  assert.equal(s.view(0).win.h5.n, 0);
});

test('폴더 이름 → 솔루션 (긴 것 먼저 · 모르는 폴더는 그 밖)', () => {
  const m = U.projMapper([{ key: 'pq', dir: '/opt/workapp' }, { key: 'pq2', dir: '/opt/workapp/sub' }, { key: 'ph', dir: '/var/www' }]);
  assert.equal(m('-opt-workapp'), 'pq'); assert.equal(m('-opt-workapp-sub'), 'pq2'); assert.equal(m('-var-www'), 'ph'); assert.equal(m('-tmp'), 'other');
});

test('공식 사용량 모양 — % · 풀리는 시각', () => {
  const r = U.officialReader({ credFile: '/nonexistent' });
  const v = r._norm({ five_hour: { utilization: 37.6, resets_at: '2026-12-15T12:00:00Z' }, seven_day: { utilization: 12, resets_at: null }, seven_day_opus: null });
  assert.deepEqual(v.h5, { used: 38, resetsAt: Date.parse('2026-12-15T12:00:00Z') });
  assert.deepEqual(v.d7, { used: 12, resetsAt: null });
  assert.equal(v.d7opus, null);
  r.tick(); assert.equal(r.view().err, 'nocred');
});

test('사용량은 주인 화면만 — 팀원·AI 에겐 빈 칸', () => {
  const { loadBoard } = require('./sandbox');
  const { board, sb } = loadBoard();
  try {
    const out = { claudeUsage: { ready: true } };
    assert.equal(board.scopeBoard(out, { role: 'member', user: 'm1', projects: ['workapp'] }).claudeUsage, null);
    assert.equal(board.scopeBoard(out, { role: 'agent', user: 'a', projects: ['*'] }).claudeUsage, null);
    const v = board.usageView();
    assert.ok(v.win && v.win.h5 && v.official && v.official.off, '기본은 공식 사용량 읽기 꺼짐');
  } finally { sb.cleanup(); }
});
