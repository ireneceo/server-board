'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { loadBoard, makeSandbox } = require('./sandbox');

const tmp = makeSandbox();
const projDir = path.join(tmp.root, 'sol'), prodDir = path.join(tmp.root, 'prod'), fakeBin = path.join(tmp.root, 'fakebin');
for (const d of [projDir, prodDir, fakeBin]) fs.mkdirSync(d, { recursive: true });
const ROWS = path.join(tmp.root, 'rows.txt'), BUILDLOG = path.join(tmp.root, 'build.log');
fs.writeFileSync(path.join(prodDir, '.env'), 'DB_USER=u\nDB_NAME=n\nDB_PASSWORD="p"\n');
fs.writeFileSync(path.join(prodDir, '.last-deployed-commit'), 'abc1234def\n');
// 가짜 mysql — 표준 입력(조회문)은 버리고 ROWS 를 내보냄 · ROWS 가 «ERROR» 로 시작하면 실패처럼
fs.writeFileSync(path.join(fakeBin, 'mysql'), `#!/bin/sh\ncat > /dev/null\ncat ${JSON.stringify(ROWS)}\ngrep -q '^ERROR' ${JSON.stringify(ROWS)} && exit 1\nexit 0\n`, { mode: 0o755 });
process.env.PATH = fakeBin + ':' + process.env.PATH;
fs.writeFileSync(path.join(projDir, 'q.sql'), "SELECT JSON_OBJECT('id', id) FROM t;\n");
fs.writeFileSync(path.join(projDir, 'build.js'), `
const fs = require('fs'), http = require('http'); const a = process.argv.slice(2); const opt = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; };
fs.appendFileSync(${JSON.stringify(BUILDLOG)}, JSON.stringify(a) + '\\n');
const post = (b) => new Promise((ok) => { const u = new URL('/api/inquiries', process.env.BOARD_URL); const d = Buffer.from(JSON.stringify(b));
  const r = http.request({ hostname: u.hostname, port: u.port, path: u.pathname, method: 'POST', headers: { 'content-type': 'application/json', 'content-length': d.length, origin: 'http://localhost:8800', host: 'localhost:8800', 'x-test-sock': 'agent' } }, (res) => { let s = ''; res.on('data', (c) => s += c); res.on('end', () => ok(res.statusCode)); }); r.end(d); });
(async () => {
  if (a[0] === '--build') {
    let raw = ''; for await (const c of process.stdin) raw += c;
    const items = raw.split('\\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l)).map((r) => ({ ref: 'fb#' + r.id, kind: 'feedback', at: '2026-12-15', who: '로그인 사용자', title: '',
      verdict: r.answered ? '이미 해결' : '확인 중', basis: r.answered ? '답함' : '접수 하루 안', replied: r.answered ? '답함(12-15)' : '아직', next: r.answered ? '닫기' : '조사 기다림', needsOwner: !r.answered, link: '', queueRef: '', draft: '', _orig: { title: r.t || '', head: '' } }));
    fs.writeFileSync(opt('--out'), JSON.stringify({ builtAt: new Date().toISOString(), total: items.length, items, base: items }));
    return;
  }
  if (a[0] === '--fail') { process.exit((await post({ project: 'demo', ok: false, note: opt('--fail') })) === 200 ? 0 : 1); }
  if (a[0] === '--post') {
    const doc = JSON.parse(fs.readFileSync(opt('--file'), 'utf8'));
    const byRef = new Map(doc.base.map((b) => [b.ref, b]));
    for (const x of doc.items) { if (!x.title) { console.error(x.ref + ': title 비어 있음'); process.exit(1); } if (x.title === byRef.get(x.ref)._orig.title) { console.error(x.ref + ': 원문 그대로'); process.exit(1); } }
    const items = doc.items.map((x) => { const b = byRef.get(x.ref); return Object.assign({}, x, { needsOwner: b.needsOwner, replied: b.replied, _orig: undefined }); });
    process.exit((await post({ project: 'demo', ok: true, checkedAt: doc.builtAt, items })) === 200 ? 0 : 1);
  }
  process.exit(2);
})();
`);
const conf = { sql: 'q.sql', build: 'build.js', everyMin: 20 };
const { board, sb } = loadBoard({ projects: [
  { key: 'demo', name: 'Demo', dir: projDir, stateFile: 'session-state.md', inquiries: '문의 절', inquiryRefresh: conf, prodSsh: 'nobody@127.0.0.1', prodDir: '/nowhere', fbtLocal: prodDir, inquiryProbe: { script: 'probe.js', everyMin: 2 } },
  { key: 'off', name: 'Off', dir: projDir, stateFile: 'session-state.md', inquiries: '문의 절' },
] });
test.after(() => { sb.cleanup(); tmp.cleanup(); });
const rows = (list) => fs.writeFileSync(ROWS, list.map((r) => JSON.stringify(Object.assign({ src: 'fb' }, r))).join('\n') + '\n');
const tick = async () => { board.inqrMem.at = {}; await board.inqRefreshTick(true); };
const L = () => (board.loadState().inquiries || {}).demo || {};
const byRef = (ref) => (L().items || []).find((x) => x.ref === ref);
const posts = () => fs.existsSync(BUILDLOG) ? fs.readFileSync(BUILDLOG, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((a) => a[0] === '--post').length : 0;

test('알아채기가 바뀐 것을 보면 목록도 바로 — 20분 안 기다림 · 그대로면 안 읽음', async () => {
  const OUT = path.join(projDir, 'probe-out.json');
  fs.writeFileSync(path.join(projDir, 'probe.js'), `process.stdout.write(require('fs').readFileSync(${JSON.stringify(OUT)}, 'utf8'))`);
  const item = (id, last) => ({ ref: 'fb#' + id, at: last, last, lastBy: 'staff', status: 'reviewing', who: 'u1' });
  const probe = async (items) => { fs.writeFileSync(OUT, JSON.stringify({ ok: true, items })); board.inqProbeMem.at = {}; await board.inqFlowTick(); };
  const reads = () => fs.existsSync(BUILDLOG) ? fs.readFileSync(BUILDLOG, 'utf8').split('\n').filter((l) => l.includes('--build')).length : 0;
  const settle = async (n) => { for (let i = 0; i < 60 && reads() < n; i++) await new Promise((r) => setTimeout(r, 100)); while (board.inqrMem.busy) await new Promise((r) => setTimeout(r, 50)); };
  await new Promise((r) => board.server.listen(0, '127.0.0.1', r));
  const s = board.loadState(); s.inqAuto = { demo: 3 }; board.saveState(s);
  try {
    rows([]); await tick(); const n0 = reads();   // 방금 목록을 읽음 — 20분 간격 안
    await probe([]); await new Promise((r) => setTimeout(r, 900));
    assert.equal(reads(), n0, '켠 뒤 첫 읽기는 비교할 것이 없음');
    rows([{ id: 484 }]); await probe([item(484, '2026-12-29T14:30:41Z')]); await settle(n0 + 1);
    assert.equal(reads(), n0 + 1); assert.ok(byRef('fb#484'), '새 피드백이 바로 목록에');
    await probe([item(484, '2026-12-29T14:30:41Z')]); await new Promise((r) => setTimeout(r, 900));
    assert.equal(reads(), n0 + 1, '그대로면 목록을 다시 안 읽음');
  } finally {
    await new Promise((r) => board.server.close(r));
    const e = board.loadState(); delete e.inqAuto; delete e.inquiries; delete e.inqRefresh; board.saveState(e); fs.rmSync(BUILDLOG, { force: true });
  }
});

test('켜는 값 — inquiries·조회 파일·build 가 솔루션 폴더 안이어야', () => {
  const base = { key: 'x', dir: '/d', inquiries: 'y', prodSsh: 'a@b', prodDir: '/p' };
  assert.ok(board.inqrConf(Object.assign({}, base, { inquiryRefresh: conf })));
  assert.equal(board.inqrConf(Object.assign({}, base, { inquiryRefresh: { sql: '../x.sql', build: 'b.js' } })), null, '.. 금지');
  assert.equal(board.inqrConf(Object.assign({}, base, { inquiryRefresh: { sql: '/etc/x.sql', build: 'b.js' } })), null, '절대 경로 금지');
  assert.equal(board.inqrConf(Object.assign({}, base, { inquiryRefresh: { sql: 'a.sql', build: 'b.js; rm -rf /' } })), null, '셸 기호 금지');
  assert.equal(board.inqrConf(Object.assign({}, base, { inquiries: undefined, inquiryRefresh: conf })), null, '문의 칸 없는 솔루션');
  assert.equal(board.inqrConf(Object.assign({}, base, { prodSsh: undefined, inquiryRefresh: conf })), null, '운영 접속 값 없음');
  assert.equal(board.inqrConf(Object.assign({}, base, { inquiryRefresh: { sql: 'a.sql', build: 'b.js', everyMin: 1 } })).every, 10 * 60e3, '10분보다 자주 안 읽음');
});

test('20분 확인 — 새 번호만 올림 · 지난 줄 재사용 · 바뀐 줄은 기계 값 · 그대로면 안 올림 · 못 읽으면 세 번째에 «확인 못 함»', async () => {
  await new Promise((r) => board.server.listen(0, '127.0.0.1', r));
  const port = board.server.address().port;
  const call = (p, b) => new Promise((ok, no) => {
    const pr = http.request({ host: '127.0.0.1', port, path: p, method: 'POST', agent: false, headers: { 'x-test-sock': 'agent', host: 'localhost:8800', origin: 'http://localhost:8800', 'content-type': 'application/json' } }, (r) => { let d = ''; r.on('data', (c) => d += c); r.on('end', () => ok({ code: r.statusCode, j: JSON.parse(d || '{}') })); });
    pr.on('error', no); pr.end(JSON.stringify(b));
  });
  try {
    // ① 처음 — 목록 없음 → 올림 · 새 번호는 «요약 전» · 운영 배포 커밋을 build 에 넘김
    rows([{ id: 1, t: '원문 제목 하나' }, { id: 2 }]);
    await tick();
    assert.deepEqual((L().items || []).map((x) => x.ref).sort(), ['fb#1', 'fb#2']);
    assert.match(byRef('fb#1').title, /^새 피드백 fb#1 — 요약 전/);
    const builds = fs.readFileSync(BUILDLOG, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((a) => a[0] === '--build');
    assert.deepEqual(builds[0].slice(-2), ['--deployed', 'abc1234def'], '운영 .last-deployed-commit');
    assert.equal(posts(), 1);
    // 방이 정기 점검으로 요약·판단·초안을 채워 올림
    let r = await call('/api/inquiries', { project: 'demo', checkedAt: new Date().toISOString(), items: [
      { ref: 'fb#1', kind: 'feedback', title: '근태 월 합계 보기 요청', verdict: '개발 필요', basis: 'AI 조사 needs_fix', replied: '아직', next: '진행 승인', needsOwner: true },
      { ref: 'fb#2', kind: 'feedback', title: '사용법 문의', verdict: '답장만 필요', basis: '이미 있는 기능', replied: '아직', next: '초안대로 답장', needsOwner: true, draft: '안녕하세요 — 메뉴에서 …' }] });
    assert.equal(r.code, 200, JSON.stringify(r.j));
    const roomAt = L().checkedAt;
    // ② 그대로 — 안 올림(방 판단 유지) · 자동 확인 시각만
    await tick();
    assert.equal(posts(), 1, '바뀐 것 없으면 --post 안 함');
    assert.equal(L().checkedAt, roomAt);
    assert.ok(board.loadState().inqRefresh.demo.at, '자동 확인 시각');
    assert.equal(byRef('fb#2').draft, '안녕하세요 — 메뉴에서 …');
    // ③ 새 번호 — 올림 · 그대로인 줄은 방이 쓴 요약·판단·초안 그대로 · 새 줄은 «요약 전»
    rows([{ id: 1, t: '원문 제목 하나' }, { id: 2 }, { id: 3 }]);
    await tick();
    assert.equal(posts(), 2);
    assert.equal(byRef('fb#1').title, '근태 월 합계 보기 요청');
    assert.equal(byRef('fb#1').verdict, '개발 필요');
    assert.equal(byRef('fb#2').draft, '안녕하세요 — 메뉴에서 …', '상태 그대로면 초안도 그대로');
    assert.match(byRef('fb#3').title, /^새 피드백 fb#3 — 요약 전/);
    assert.ok(board.loadState().inqRefresh.demo.added.includes('fb#3'));
    // ④ 상태가 바뀜(답함) — 요약은 그대로, 판단·근거는 기계 값, 초안은 비움(낡은 초안이 자동 답장으로 가지 않게)
    rows([{ id: 1, t: '원문 제목 하나' }, { id: 2, answered: 1 }, { id: 3 }]);
    await tick();
    assert.equal(posts(), 3);
    assert.equal(byRef('fb#2').title, '사용법 문의');
    assert.equal(byRef('fb#2').verdict, '이미 해결');
    assert.equal(byRef('fb#2').replied, '답함(12-15)');
    assert.equal(byRef('fb#2').draft, '');
    assert.equal(byRef('fb#2').needsOwner, false);
    // ⑤ 닫힘 — 목록에서 빠짐
    rows([{ id: 1, t: '원문 제목 하나' }, { id: 3 }]);
    await tick();
    assert.equal(posts(), 4);
    assert.equal(byRef('fb#2'), undefined);
    // ⑥ 칸이 아직 없음(배포 전) — 조용히 건너뜀 · «확인 못 함» 아님
    fs.writeFileSync(ROWS, "ERROR 1054 (42S22) at line 1: Unknown column 'fi.ack_sent_at' in 'field list'\n");
    await tick(); await tick(); await tick();
    assert.equal(L().failAt, undefined);
    // ⑦ 못 읽음 — 두 번은 기다리고 세 번째에 «확인 못 함»(지난 목록 그대로)
    fs.writeFileSync(ROWS, 'ERROR 1038 (HY001) at line 1: Out of sort memory\n');
    await tick(); await tick();
    assert.equal(L().failAt, undefined, '두 번까진 표시 안 함');
    assert.ok(board.loadState().inqRefresh.demo.errAt);
    await tick();
    assert.ok(L().failAt, '세 번째 «확인 못 함»');
    assert.equal((L().items || []).length, 2, '지난 목록 그대로');
    // ⑧ 다시 읽히면 «확인 못 함» 지움(바뀐 것 없어도 한 번 올림)
    rows([{ id: 1, t: '원문 제목 하나' }, { id: 3 }]);
    await tick();
    assert.equal(L().failAt, undefined);
    assert.equal(posts(), 5);
  } finally { await new Promise((r) => board.server.close(r)); }
});
