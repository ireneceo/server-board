// 솔루션 AI API 사용액 — 기록 파일(새로 붙은 부분만)·DB·스크립트 읽기 · 오늘/이번 달/지난달 가르기 · 실패해도 지난 숫자 · 비밀번호 안 샘 · 주인만
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const S = require('../ai-spend');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aispend-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
const T = Date.parse('2027-01-02T10:00:00Z');
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + ' != ' + b);
const row = (at, usd, step = 'image') => JSON.stringify({ at, step, model: 'm1', usd }) + '\n';

test('jsonl — 날짜 경계(UTC) · 새로 붙은 부분만 · 반쯤 쓰인 줄은 다음에 · 깨진 줄 건너뜀', async () => {
  const f = path.join(dir, 'log.jsonl');
  fs.writeFileSync(f, row('2026-11-30T23:59:59Z', 9) + row('2026-12-31T23:59:59Z', 2) + 'x{\n' + row('2027-01-01T00:00:00Z', 0.5) + row('2027-01-02T01:00:00Z', 0.25));
  const p = [{ key: 'a', name: 'A', dir, aiUsage: { providers: ['OpenAI'], labels: { image: '그림' }, missing: ['소리'], sources: [{ kind: 'jsonl', file: 'log.jsonl', purpose: 'step' }] } }];
  const s = S.make({ now: () => T, run: async () => ({ code: 1 }) });
  assert.equal(s.view(), null);
  await s.tick(p);
  let v = s.view().projects[0];
  near(v.today, 0.25); near(v.month, 0.75); near(v.prev, 2); assert.equal(v.n, 2);
  assert.equal(v.uses[0].name, '그림'); assert.equal(v.last, '2027-01-02'); assert.deepEqual(v.errs, []);
  const more = row('2027-01-02T02:00:00Z', 1);
  fs.appendFileSync(f, more.slice(0, 20)); await s.tick(p); near(s.view().total.today, 0.25);
  fs.appendFileSync(f, more.slice(20)); await s.tick(p); near(s.view().total.today, 1.25); near(s.view().total.month, 1.75);
  fs.unlinkSync(f); await s.tick(p); v = s.view().projects[0];
  near(v.today, 1.25); assert.equal(v.errs.length, 1, '못 읽으면 지난 숫자 + 까닭');
});

test('jsonl — 접힌 줄은 calls 만큼 · 단가 모르는 모델은 알림(지난달부터) · 파일이 접혀 바뀌면 처음부터 다시(두 번 안 셈)', async () => {
  const f = path.join(dir, 'fold.jsonl'), at = '2027-01-02T01:00:00Z', line = (o) => JSON.stringify(Object.assign({ at, step: 'word', model: 'm1', usd: 0.1 }, o)) + '\n';
  fs.writeFileSync(f, line() + line() + line({ model: 'new', usd: 0, priceUnknown: true }) + line({ at: '2026-11-01T00:00:00Z', model: 'old', usd: 0, priceUnknown: true }));
  const p = [{ key: 'f', dir, aiUsage: { sources: [{ kind: 'jsonl', file: 'fold.jsonl', purpose: 'step' }] } }], s = S.make({ now: () => T, run: async () => ({ code: 1 }) });
  await s.tick(p); let v = s.view().projects[0];
  near(v.month, 0.2); assert.equal(v.n, 3); assert.deepEqual(v.noPrice, [{ model: 'new', n: 1 }]);
  fs.writeFileSync(f + '.tmp', line({ usd: 0.2, calls: 2 }) + line({ model: 'new', usd: 0, priceUnknown: true, calls: 4 }) + line() + line()); fs.renameSync(f + '.tmp', f);
  await s.tick(p); v = s.view().projects[0];
  near(v.month, 0.4); assert.equal(v.n, 8); assert.deepEqual(v.noPrice, [{ model: 'new', n: 4 }]);
});

test('mysql — 읽기 전용 한 줄 · 비밀번호는 환경으로만, 오류에도 안 남음 · @시험이름은 용도로 모음', async () => {
  fs.writeFileSync(path.join(dir, '.env'), 'DB_HOST=localhost\nDB_USER=u\nDB_PASSWORD="p#w d"\nDB_NAME=d1\n');
  let got, res = { code: 0, out: '2027-01-02\topenai\tgpt\tkb@t1\t3\t0.100000\n2027-01-02\topenai\tgpt\tkb\t1\t0.200000\n', err: '' };
  const s = S.make({ now: () => T, run: async (f, a, o) => { got = { f, a, o }; return res; } });
  const p = [{ key: 'b', dir, aiUsage: { sources: [{ kind: 'mysql', env: '.env', table: 't', calls: 'calls', provider: 'provider', purpose: 'purpose', match: { key_source: 'platform' } }] } }];
  await s.tick(p);
  const v = s.view().projects[0]; near(v.today, 0.3); assert.equal(v.uses.length, 1); assert.equal(v.n, 4);
  assert.equal(got.o.env.MYSQL_PWD, 'p#w d'); assert.ok(!got.a.join(' ').includes('p#w d'));
  const sql = got.a[got.a.indexOf('-e') + 1];
  assert.match(sql, /READ ONLY; SELECT /); assert.match(sql, /`key_source` = 'platform'/); assert.doesNotMatch(sql, /INSERT|UPDATE|DELETE/i);
  res = { code: 1, out: '', err: 'ERROR 1045 p#w d' }; await s.tick(p);
  const w = s.view().projects[0]; near(w.today, 0.3); assert.ok(w.errs[0].startsWith('ERROR 1045')); assert.ok(!w.errs[0].includes('p#w d'));
});

test('script · 한 번도 못 읽은 곳은 0 이 아니라 «모름» · 잘못 적은 설정은 알림', async () => {
  const s = S.make({ now: () => T, run: async (f, a) => a[0] === 'ok.js' ? { code: 0, out: JSON.stringify({ rows: [{ date: '2027-01-01', model: 'x', purpose: 'y', calls: 2, usd: 0.4 }, { date: 'bad', usd: 5 }, { date: '2027-01-01', usd: -1 }] }) } : { code: 2, out: '' } });
  await s.tick([{ key: 'c', dir, aiUsage: { sources: [{ kind: 'script', script: 'ok.js' }] } }, { key: 'd', dir, aiUsage: { sources: [{ kind: 'script', script: 'no.js' }, { kind: 'jsonl', file: '../밖' }] } }, { key: 'e', dir }]);
  const v = s.view(), c = v.projects.find((x) => x.key === 'c'), d = v.projects.find((x) => x.key === 'd');
  near(c.month, 0.4); assert.equal(c.known, true); assert.equal(d.known, false); assert.equal(d.errs.length, 2); assert.equal(v.projects.length, 2);
});

test('설정 — 폴더 밖·SQL 끼워 넣기 거절', () => {
  const bad = (x) => S.conf({ dir, aiUsage: { sources: [x] } }).bad;
  assert.equal(bad({ kind: 'mysql', env: '.env', table: 't; DROP TABLE x' }), 1);
  assert.equal(bad({ kind: 'mysql', env: '.env', table: 't', match: { a: "x' OR 1=1" } }), 1);
  assert.equal(bad({ kind: 'mysql', env: '/etc/passwd', table: 't' }), 1);
  assert.equal(bad({ kind: 'script', script: '../x.js' }), 1);
});

test('주인만 — 팀원에게 가는 자료에서 빠짐', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /if \(!isOwner\(who\) && out && 'aiSpend' in out\) out = Object\.assign\(\{\}, out, \{ aiSpend: null \}\)/);
});
