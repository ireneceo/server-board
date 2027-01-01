'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { loadBoard } = require('./sandbox');

const { board, sb } = loadBoard();
test.after(() => sb.cleanup());
const dir = path.join(sb.root, 'proj'); fs.mkdirSync(path.join(sb.home, 'dev-server', 'board'), { recursive: true });
const git = (...a) => execFileSync('git', ['-C', dir].concat(a), { encoding: 'utf8' }).trim();
const add = (f, t, m) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), t, { mode: 0o755 }); git('add', '-A'); git('commit', '-qm', m || f); return git('rev-parse', 'HEAD'); };
git('init', '-q'); git('config', 'user.email', 't@t'); git('config', 'user.name', 't');
const proj = { key: 'demo', name: 'Demo', dir, deploy: { command: './deploy.sh --routine', minMemMb: 1 } };
const run = async (pin) => {
  try { fs.unlinkSync(path.join(sb.dir, 'deploy.lock')); } catch (_) {}
  const r = await board.runner.start(proj, { via: 'button', by: 't', pin }); if (!r.ok) return r;
  for (let i = 0; i < 200 && board.loadState().deployRuns.demo.result === 'running'; i++) await new Promise((s) => setTimeout(s, 25));
  return board.loadState().deployRuns.demo;
};

test('고정한 커밋을 넘김 — 기록의 [pin] 이 같을 때만 성공 · 스크립트가 무시하면 «모름» · 역사에 없는 커밋은 시작 안 함', async () => {
  const good = add('deploy.sh', '#!/bin/sh\necho "[pin] ${DEPLOY_PIN_COMMIT:-$(git -C "$(dirname "$0")" rev-parse HEAD)}"\n'); add('b.js', '2');
  const at = '2026-12-31T00:00:00.000Z';
  let r = await run({ commit: good, at }); assert.equal(r.result, 'ok', r.why); assert.equal(r.commit, good); assert.equal(board.loadState().deployDoneAt.demo, at, '그 뒤 끝난 일은 아직 안 나간 것');
  r = await run(null); assert.equal(r.result, 'ok'); assert.equal(r.pinned, undefined); assert.equal(r.commit, git('rev-parse', 'HEAD')); assert.notEqual(board.loadState().deployDoneAt.demo, at);
  assert.equal((await run({ commit: 'a'.repeat(40), at })).ok, false); assert.equal((await run({ commit: 'zz', at })).ok, false);
  const odd = add('deploy.sh', '#!/bin/sh\necho ok\n'); assert.match((await run({ commit: good, at })).err, /스크립트가 바뀜/, '누른 뒤 스크립트가 바뀌면 시작 안 함');
  add('c.js', '3'); r = await run({ commit: odd, at }); assert.equal(r.result, 'unknown'); assert.match(r.why, /고정한 커밋/);
});

test('운영에 있는 커밋 — 표식이 같을 때만 고정한 때를 기준으로 · 다른 길로 배포되면 운영 시각', () => {
  const st = { prodSeen: { demo: { at: '2026-12-31T10:00:00.000Z' } }, deployedCommit: { demo: { commit: 'c', marker: '2026-12-31T10:00:00.000Z', cut: '2026-12-31T07:00:00.000Z' } } };
  assert.equal(board.prodCut(st, 'demo'), Date.parse('2026-12-31T07:00:00.000Z')); assert.equal(board.shippedNow(st, 'demo').commit, 'c');
  st.prodSeen.demo.at = '2026-12-31T12:00:00.000Z'; assert.equal(board.prodCut(st, 'demo'), Date.parse(st.prodSeen.demo.at)); assert.equal(board.shippedNow(st, 'demo'), null);
  assert.equal(board.prodCut({}, 'demo'), 0);
});

test('검사에 걸려 고친 뒤 — 일시적 실패면 그대로 · 고침만이면 고침까지 · 남의 커밋이 앞에 끼면 지금 커밋까지 · 꼬리표가 없으면 넓힘', async () => {
  const c0 = add('scripts/verify-split.json', JSON.stringify({ paths: ['src'], ignore: [], nowPaths: ['auth'], fastNote: 'x', batch: 'y' })), pin = { commit: c0, at: 'T' }, head = () => git('rev-parse', 'HEAD');
  const go = (fix) => board.pinAfterFail(proj, pin, { commit: c0, pendingFix: fix }, head());
  assert.deepEqual(await go(true), { pin });
  add('src/o.js', '1'); assert.deepEqual(await go(false), { pin }, '일시적 실패 — 뒤 커밋은 안 나감'); assert.equal((await go(true)).pin.commit, head(), '꼬리표 없음 — 넓힘');
  add('src/f.js', '1', 'fix\n\nBoard-Verify: fix'); assert.equal((await go(true)).pin.commit, head(), '남의 커밋이 앞에 낌 — 지금 커밋까지(다시 검증)');
  git('reset', '-q', '--hard', c0); const f = add('src/f.js', '1', 'fix\n\nBoard-Verify: fix'); add('src/o.js', '2'); assert.deepEqual(await go(true), { pin: { commit: f, at: 'T' } });
  add('package-lock.json', '{}'); assert.equal((await go(false)).pin.commit, head(), '부품이 바뀜');
});
