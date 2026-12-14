'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawnSync } = require('child_process');
const { loadBoard } = require('./sandbox');

const { board, sb } = loadBoard({ config: { team: {
  approval: true, memberAnswers: 'project', deployConfirm: ['demo'], frontPaths: { demo: ['frontend/src/**'] },
  members: [
    { user: 'des', name: '디', role: 'member', job: 'designer', projects: ['demo'], approval: 'off' },
    { user: 'dep', name: '제', role: 'member', job: 'designer', projects: ['demo'], approval: 'on' },
    { user: 'dev', name: '개', role: 'member', job: 'developer', projects: ['demo'], approval: 'off' },
  ] } } });
test.after(() => sb.cleanup());
const P = path.join(sb.root, 'proj');
const dl = require(path.join(sb.dir, 'data-lock.js'));
const sc = require(path.join(sb.dir, 'front-scope.js'));

// typescript 파서 — 이 서버 솔루션 어딘가의 것(없으면 TSX 시험은 건너뜀 · 그때 잠금은 «파서 없음 → 거절»)
const TS_CAND = [process.env.DATA_LOCK_TS, '/opt/workapp/dev-frontend/node_modules', '/opt/studyapp/frontend/node_modules'].filter(Boolean);
const tsMods = TS_CAND.find((d) => fs.existsSync(path.join(d, 'typescript', 'package.json')));
const F = path.join(P, 'frontend/src/Profile.tsx');
const BASE = `import React from 'react';
import styled from 'styled-components';
import './x.css';
import { useUser } from '../hooks/useUser';
const Wrap = styled.div\`
  padding: 8px;
\`;
export default function Profile() {
  const { user } = useUser();
  const columns = [{ key: 'name', title: '이름' }, { key: 'phone', title: '전화' }];
  const sorted = user.items.sort((a, b) => a.at - b.at);
  return (
    <Wrap className="p">
      <Card>
        <h3>기본 정보</h3>
        <label>이름</label><input name="name" value={user.name} />
        <label>전화번호</label><input name="phone" value={user.phone} />
      </Card>
      <Card>
        <label>{t('email')}</label><input name="email" value={user.email} />
        {user.vip && <Badge level={user.level} />}
      </Card>
      <Table columns={columns} data={sorted} />
      <ul>{sorted.map((x) => <Row key={x.id} item={x} />)}</ul>
    </Wrap>
  );
}
`;
fs.mkdirSync(path.dirname(F), { recursive: true });
if (tsMods) fs.symlinkSync(tsMods, path.join(P, 'node_modules'));
const edit = (pairs) => dl.lockWhy('MultiEdit', { edits: pairs.map(([o, n]) => ({ old_string: o, new_string: n })) }, F, 'frontend/src/Profile.tsx', []);

test('TSX — 꾸미기는 통과 · 항목 추가·삭제·순서·그룹·가공은 거절', { skip: !tsMods && 'typescript 없음' }, () => {
  fs.writeFileSync(F, BASE);
  const pass = {
    'styled 고치기': [['padding: 8px;', 'padding: 16px; color: red;']],
    'styled 새로 + 감싸기': [['`;\nexport', '`;\nconst Row2 = styled.div`gap:4px`;\nexport'], ['<label>이름</label><input name="name" value={user.name} />', '<Row2><label>이름</label><input name="name" value={user.name} /></Row2>']],
    '조건부 className': [['<Wrap className="p">', '<Wrap className={cx("p", user.vip && "vip")}>']],
    '문구': [['<label>전화번호</label>', '<label>휴대폰 번호</label>']],
    't() 키': [["t('email')", "t('emailAddr')"]],
    'div 로 감싸기': [['<label>이름</label><input name="name" value={user.name} />', '<div className="row"><label>이름</label><input name="name" value={user.name} /></div>']],
    '고정 글 속성': [['<Table columns', '<Table size="small" columns']],
    'css 가져오기': [["import './x.css';", "import './x.css';\nimport './y.scss';"]],
  };
  for (const [k, e] of Object.entries(pass)) assert.equal(edit(e), null, '통과해야: ' + k);
  const deny = {
    '항목 삭제': [['        <label>전화번호</label><input name="phone" value={user.phone} />\n', '']],
    '항목 추가': [['<input name="phone" value={user.phone} />', '<input name="phone" value={user.phone} /><label>주소</label><input name="addr" value={user.addr} />']],
    '항목명만 추가': [['<label>전화번호</label>', '<label>전화번호</label><label>메모</label>']],
    '순서': [['        <label>이름</label><input name="name" value={user.name} />\n        <label>전화번호</label><input name="phone" value={user.phone} />', '        <label>전화번호</label><input name="phone" value={user.phone} />\n        <label>이름</label><input name="name" value={user.name} />']],
    '제목 없는 카드 사이 이동': [['        <label>전화번호</label><input name="phone" value={user.phone} />\n      </Card>\n      <Card>', '      </Card>\n      <Card>\n        <label>전화번호</label><input name="phone" value={user.phone} />']],
    '열 정의 순서': [["{ key: 'name', title: '이름' }, { key: 'phone', title: '전화' }", "{ key: 'phone', title: '전화' }, { key: 'name', title: '이름' }"]],
    '정렬 바꾸기': [['a.at - b.at', 'b.at - a.at']],
    '조건부 항목 삭제': [['        {user.vip && <Badge level={user.level} />}\n', '']],
    '.map 콜백': [['<Row key={x.id} item={x} />', '<Row key={x.id} item={x.child} />']],
    '데이터 열쇠 글 속성': [['name="phone"', 'name="mobile"']],
    '데이터 가져오기 바꾸기': [["import { useUser } from '../hooks/useUser';", "import { useUser } from '../hooks/useUserV1';"]],
    '문법 깨짐': [['</Card>\n      <Table', '<Table']],
  };
  for (const [k, e] of Object.entries(deny)) assert.match(String(edit(e)), /^데이터 잠금/, '거절해야: ' + k);
  // 통째 Write 로 옛 판 되돌리기
  const old = BASE.replace('        <label>전화번호</label><input name="phone" value={user.phone} />\n', '');
  assert.match(String(dl.lockWhy('Write', { content: old }, F, 'frontend/src/Profile.tsx', [])), /^데이터 잠금/);
  assert.equal(dl.lockWhy('Write', { content: BASE.replace('8px', '9px') }, F, 'frontend/src/Profile.tsx', []), null, '통째 Write 라도 꾸미기만이면 통과');
  // 주인이 푼 경로(테마 등)
  assert.equal(dl.lockWhy('Write', { content: 'x' }, F, 'frontend/src/Profile.tsx', ['frontend/src/Profile.tsx']), null);
});

test('파일 종류 — css·그림 자유 · 새 코드 파일 거절 · JSON 은 문구만 · 파서 없으면 거절', () => {
  assert.equal(dl.lockKind('a/b.scss'), 'free'); assert.equal(dl.lockKind('a/b.png'), 'free'); assert.equal(dl.lockKind('a/b.tsx'), 'ts'); assert.equal(dl.lockKind('a/b.vue'), 'plain'); assert.equal(dl.lockKind('a/ko.json'), 'json');
  assert.match(String(dl.lockWhy('Write', { content: 'export const A = 1' }, path.join(P, 'frontend/src/New.tsx'), 'frontend/src/New.tsx', [])), /새 코드 파일/);
  const J = path.join(P, 'frontend/src/ko.json'); fs.writeFileSync(J, JSON.stringify({ a: '이름', b: { c: '전화' } }));
  assert.equal(dl.lockWhy('Write', { content: JSON.stringify({ a: '성명', b: { c: '휴대폰' } }) }, J, 'frontend/src/ko.json', []), null, '번역 문구만');
  assert.match(String(dl.lockWhy('Write', { content: JSON.stringify({ b: { c: '전화' }, a: '이름' }) }, J, 'frontend/src/ko.json', [])), /^데이터 잠금/, '열쇠 순서');
  assert.match(String(dl.lockWhy('Edit', { old_string: '없는 글', new_string: 'x' }, J, 'frontend/src/ko.json', [])), /찾지 못함/);
  // 파서 없는 폴더의 TSX → 거절(닫힌 쪽)
  const N = path.join(sb.root, 'nots', 'A.tsx'); fs.mkdirSync(path.dirname(N), { recursive: true }); fs.writeFileSync(N, 'export const a = <div/>;\n');
  if (!fs.existsSync(path.join(sb.root, 'node_modules'))) assert.match(String(dl.lockWhy('Edit', { old_string: 'div', new_string: 'span' }, N, 'nots/A.tsx', [])), /typescript 파서/);
});

test('잠금만 붙은 방(«바로»·승인된 제안) — 화면 파일만 잠금 · 그 밖 도구·백엔드는 그대로', { skip: !tsMods && 'typescript 없음' }, () => {
  fs.writeFileSync(F, BASE);
  const cfg = { dir: P, paths: ['frontend/src/**'], mode: 'lock', lock: true, free: [] };
  assert.equal(sc.toolCheck(cfg, 'Bash', { command: 'git push' }, P).ok, true, 'Bash 는 막지 않음(줄였다 — 문서)');
  assert.equal(sc.toolCheck(cfg, 'mcp__x__y', {}, P).ok, true);
  assert.equal(sc.toolCheck(cfg, 'Write', { file_path: path.join(P, 'backend/routes/api.js'), content: 'x' }, P).ok, true, '백엔드는 이 잠금과 무관');
  assert.equal(sc.toolCheck(cfg, 'Edit', { file_path: F, old_string: 'padding: 8px;', new_string: 'padding: 2px;' }, P).ok, true);
  const r = sc.toolCheck(cfg, 'Edit', { file_path: F, old_string: 'a.at - b.at', new_string: 'b.at - a.at' }, P);
  assert.equal(r.ok, false); assert.match(r.why, /^데이터 잠금/);
  // 화면 확장자는 경로 목록 밖이어도 잠금
  const O = path.join(P, 'other/X.tsx'); fs.mkdirSync(path.dirname(O), { recursive: true }); fs.writeFileSync(O, 'export const X = () => <b>{a.b}</b>;\n');
  assert.equal(sc.toolCheck(cfg, 'Edit', { file_path: O, old_string: '{a.b}', new_string: '{a.c}' }, P).ok, false);
  // 훅 프로그램으로
  const cf = path.join(sb.root, 'lcfg.json'); fs.writeFileSync(cf, JSON.stringify(cfg));
  const run = (inp) => spawnSync(process.execPath, [path.join(sb.dir, 'front-guard.js'), cf], { input: JSON.stringify(inp), encoding: 'utf8' });
  assert.equal(run({ session_id: 's', tool_name: 'Edit', tool_input: { file_path: F, old_string: 'a.at - b.at', new_string: 'b.at - a.at' }, cwd: P }).status, 2);
  assert.equal(run({ session_id: 's', tool_name: 'Edit', tool_input: { file_path: F, old_string: 'padding: 8px;', new_string: 'padding: 3px;' }, cwd: P }).status, 0);
});

let port;
const tok = {};
function as(id, url, body, extra = {}) {
  return new Promise((ok, no) => {
    const headers = Object.assign({ 'x-test-sock': id === 'agent' ? 'agent' : id === 'system' ? 'system' : id === 'owner' ? 'terminal' : 'tunnel', host: 'localhost:8800', origin: 'http://localhost:8800', 'content-type': 'application/json' }, extra);
    if (tok[id]) headers.cookie = 'sb_sess_8800=' + encodeURIComponent(tok[id]);
    const r = http.request({ host: '127.0.0.1', port, path: url, method: body ? 'POST' : 'GET', agent: false, headers }, (res) => { let d = ''; res.on('data', (c) => (d += c)); res.on('end', () => { let j = {}; try { j = JSON.parse(d); } catch (_) {} ok([res.statusCode, j]); }); });
    r.on('error', no); if (body) r.write(JSON.stringify(body)); r.end();
  });
}

test('넣기·승인 — 디자이너 일은 잠금 · 승인 때 «데이터 연결 변경도 허락» 이면 풂 · 개발자는 잠금 없음 · 시작 때 훅', async () => {
  await new Promise((r) => board.server.listen(0, '127.0.0.1', r));
  port = board.server.address().port;
  for (const u of ['des', 'dep', 'dev']) tok[u] = board.auth.createSession(u, 'tunnel', true);
  try {
    const st0 = board.loadState(); st0.queue = []; board.saveState(st0);
    // «바로»('off') 디자이너 → 대기열 + 잠금
    let r = await as('des', '/api/rooms', { project: 'demo', task: '목록 화면 색 바꾸기', queue: true });
    assert.equal(r[0], 200, JSON.stringify(r[1]));
    let q = board.loadState().queue.find((x) => x.task === '목록 화면 색 바꾸기');
    assert.deepEqual(q.lock, { paths: ['frontend/src/**'] }); assert.ok(!q.direct);
    // 개발자 → 잠금 없음
    await as('dev', '/api/rooms', { project: 'demo', task: '개발자 일', queue: true });
    assert.equal(board.loadState().queue.find((x) => x.task === '개발자 일').lock, undefined);
    // «/» 명령은 잠금 안 붙임(명령 그대로)
    // 'on' 디자이너 → 제안 · 승인은 상황판이 대신 넣음(system · approved) — 체크 없음 → 잠금 / 체크 → 잠금 없음
    //   (승인 단추 길은 상황판 자기 주소로 다시 부르므로 시험 상자 밖 — 여기서는 그 부름을 그대로 흉내)
    assert.ok((await as('dep', '/api/rooms', { project: 'demo', task: '칸 순서 바꾸기', queue: true }))[1].proposal);
    for (const [ok, want] of [[false, true], [true, false]]) {
      const a = await as('system', '/api/rooms', { project: 'demo', task: '칸 순서 바꾸기 ' + ok, queue: true, by: { role: 'member', job: 'designer', user: 'dep', name: '제' }, approved: true, approvedBy: '__OWNER__', dataOk: ok || undefined });
      assert.equal(a[0], 200, JSON.stringify(a[1])); assert.ok(!a[1].proposal);
      const it = board.loadState().queue.find((x) => x.task === '칸 순서 바꾸기 ' + ok);
      assert.equal(!!it.lock, want, '승인 체크 ' + ok);
    }
    // 시작 — 잠금 훅(Edit|Write 만) · 머리글 · 기록 mode lock · 재개 때 다시
    const log = process.env.FAKE_BG_LOG; try { fs.unlinkSync(log); } catch (_) {}
    const proj = board.loadProjects().find((p) => p.key === 'demo');
    const s1 = board.loadState(); s1.direct = {}; board.saveState(s1);
    await board.startQueuedNow(q, proj);
    const a1 = JSON.parse(fs.readFileSync(log, 'utf8').trim().split('\n').pop());
    const si = a1.indexOf('--settings'); assert.ok(si > 0, JSON.stringify(a1));
    assert.match(a1[si + 1], /front-guard\.js/); assert.match(a1[si + 1], /Edit\|Write/); assert.ok(!a1.includes('--strict-mcp-config'), '잠금만 — MCP 등은 그대로');
    assert.match(a1[a1.length - 1], /\[데이터 잠금/);
    const d = board.loadState().direct.deadbeef; assert.equal(d.mode, 'lock'); assert.equal(d.user, 'des');
    const cfg = JSON.parse(fs.readFileSync(path.join(sb.dir, 'log', 'direct', d.token + '.json'), 'utf8'));
    assert.equal(cfg.mode, 'lock'); assert.equal(cfg.lock, true);
    const inh = board.directInherit('deadbeef'); assert.deepEqual(inh.lock, { paths: ['frontend/src/**'] }); assert.ok(!inh.direct);
    const s2 = board.loadState(); s2.queue = [{ qid: 'ql2', project: 'demo', task: '답', title: '답', resumeSessionId: 'deadbeef-0000-0000-0000-000000000000', createdAt: new Date().toISOString() }]; board.saveState(s2);
    await board.startQueuedNow(board.loadState().queue[0], proj);
    const a2 = JSON.parse(fs.readFileSync(log, 'utf8').trim().split('\n').pop());
    assert.ok(a2.includes('--resume') && a2.includes('--settings'), JSON.stringify(a2));
    assert.equal(board.plainItem({ task: 'x', lock: { paths: [] } }), false, '잠금 일은 묶음에서 뺌');
    // 바로 진행('front') 방도 잠금 — 설정 파일 lock 기본
    // 팀 저장 — designFree
    const team = { approval: true, deployConfirm: ['demo'], frontPaths: { demo: ['frontend/src/**'] }, designFree: { demo: ['frontend/src/theme/**'] }, members: [{ user: 'des', name: '디', role: 'member', job: 'designer', projects: ['demo'], approval: 'off' }] };
    assert.equal((await as('owner', '/api/team', { team }))[0], 200);
    assert.deepEqual((await as('owner', '/api/team'))[1].team.designFree, { demo: ['frontend/src/theme/**'] });
  } finally { board.server.closeAllConnections(); await new Promise((r) => board.server.close(r)); }
});

test('끝난 뒤 — 잠금만 방: 화면 파일을 고쳤는데 훅 기록이 없으면 «잠금 미검증»', () => {
  const rv = require(path.join(sb.dir, 'review.js'));
  const tr = (edits) => { const f = path.join(sb.root, 'tr' + Math.random() + '.jsonl'); fs.writeFileSync(f, edits.map((e) => JSON.stringify({ message: { content: [{ type: 'tool_use', name: e[0], input: e[1] }] } })).join('\n')); return f; };
  const hl = path.join(sb.root, 'lh.log'); fs.writeFileSync(hl, JSON.stringify({ sid: 'S1', tool: 'Edit', ok: true }) + '\n');
  const front = { mode: 'lock', paths: ['frontend/src/**'], hookLog: hl, sid: 'S1' };
  const t1 = tr([['Edit', { file_path: F }]]);
  assert.deepEqual(rv.grade({ report: '✅', transcript: t1, dir: P, paths: ['nothing/**'], front }).why, [], '훅이 걸렸으면 보통 등급');
  assert.ok(rv.grade({ report: '✅', transcript: t1, dir: P, paths: ['nothing/**'], front: Object.assign({}, front, { sid: 'X' }) }).why.includes('data-lock-unverified'));
  assert.deepEqual(rv.grade({ report: '✅', transcript: tr([['Edit', { file_path: path.join(P, 'backend/a.js') }]]), dir: P, paths: ['nothing/**'], front: Object.assign({}, front, { sid: 'X' }) }).why, [], '백엔드만 고친 승인 방은 무관');
});

test('Fable 완료 검증 고침 — 값 없는 속성·고정 글 속성·t() 둘째 인자·styled attrs·자유 경로 «..»', { skip: !tsMods && 'typescript 없음' }, () => {
  const G = path.join(P, 'frontend/src/Form.tsx');
  const src = `import styled from 'styled-components';
const In = styled.input.attrs({ type: 'text', name: 'a' })\`border:0;\`;
export const Form = ({ data, db }) => (
  <form>
    <input name="a" required />
    <Select isMulti mode="edit" size="sm" placeholder="고르세요" />
    <input type="file" accept=".png" step="1" data-field="x" />
    <Icon size={16} />
    <p>{t('usage.head', { n: data.copy.filter((p) => p.kind === 'chat').length })}</p>
    <b>{db.t('users')}</b>
    <In />
  </form>
);
`;
  fs.writeFileSync(G, src);
  const e = (o, n) => dl.lockWhy('Edit', { old_string: o, new_string: n }, G, 'frontend/src/Form.tsx', []);
  for (const [o, n] of [['<input name="a" required />', '<input name="a" />'], ['isMulti ', ''], ['mode="edit"', 'mode="view"'], ['accept=".png"', 'accept=".jpg"'], ['step="1"', 'step="2"'], ['data-field="x"', 'data-field="y"'],
    ['.filter(', '.slice('], ["db.t('users')", "db.t('orders')"], ["name: 'a' }", "name: 'b' }"], ['placeholder="고르세요" ', '']])
    assert.match(String(e(o, n)), /^데이터 잠금/, '거절해야: ' + o);
  for (const [o, n] of [['size="sm"', 'size="lg"'], ['size={16}', 'size={18}'], ['placeholder="고르세요"', 'placeholder="선택"'], ["t('usage.head'", "t('usage.title'"], ['border:0;', 'border:1px solid;']])
    assert.equal(e(o, n), null, '통과해야: ' + o);
  // Bash rm — 자유 경로를 «..» 로 빠져나가면 진짜 경로로 판정
  fs.mkdirSync(path.join(P, 'frontend/src/theme'), { recursive: true }); fs.writeFileSync(path.join(P, 'frontend/src/theme/t.ts'), 'export const c = 1;\n');
  const cfg = { dir: P, paths: ['frontend/src/**'], free: ['frontend/src/theme/**'] };
  assert.ok(sc.bashWhy('rm frontend/src/theme/../Form.tsx', cfg, P), '«..» 로 잠긴 파일');
  assert.equal(sc.bashWhy('cd frontend/src/theme && rm t.ts', cfg, P), null, '자유 경로 안 파일은 cd 뒤에도 됨');
});

test('Fable 완료 검증 고침 — 디자이너는 잠금 없는 방에 답 못 함 · 넘김·맥 결과·합침에 잠금 유지 · 승인 일 머리글', async () => {
  board.setTeamForTest({ approval: true, memberAnswers: 'project', deployConfirm: ['demo'], frontPaths: { demo: ['frontend/src/**'] }, members: [{ user: 'des', name: '디', role: 'member', job: 'designer', projects: ['demo'], approval: 'off', answers: 'project' }, { user: 'dev', name: '개', role: 'member', job: 'developer', projects: ['demo'], answers: 'project' }] });
  const st = board.loadState(); st.direct = { abcd0001: { token: 'lt', mode: 'lock', project: 'demo', user: 'des', paths: [], at: new Date().toISOString() } }; board.saveState(st);
  process.env.FAKE_AGENTS = JSON.stringify([{ id: 'abcd0001', sessionId: 'abcd0001-x', cwd: P, kind: 'background', status: 'idle' }, { id: 'abcd0002', sessionId: 'abcd0002-x', cwd: P, kind: 'background', status: 'idle' }]); board.resetAgentsCache();
  const des = { role: 'member', job: 'designer', user: 'des', name: '디', projects: ['demo'] }, dev = { role: 'member', job: 'developer', user: 'dev', name: '개', projects: ['demo'] };
  const r1 = await board.permit(des, '/api/rooms/abcd0002/reply', { text: 'x' });
  assert.ok(r1 && r1[0] === 403, '잠금 없는 방: ' + JSON.stringify(r1));
  assert.equal(await board.permit(des, '/api/rooms/abcd0001/reply', { text: 'x' }), null, '자기 잠금 방');
  assert.equal(await board.permit(dev, '/api/rooms/abcd0002/reply', { text: 'x' }), null, '개발자는 설정대로');
  process.env.FAKE_AGENTS = '[]'; board.resetAgentsCache();
  // 대화 너무 긴 방 넘김
  const s2 = board.loadState(); s2.queue = []; s2.handover = {}; s2.completed = {}; s2.userStopped = {};
  board.handoverRooms([{ kind: 'background', id: 'abcd0001', sessionId: 'abcd0001-x', alive: false, status: { tooLong: true }, project: 'demo', name: '방', cwd: P, lastActivity: Date.now() }], s2, Date.now());
  assert.deepEqual(s2.queue[0].lock, { paths: [] }, '넘긴 새 방도 잠금');
  // 맥 결과 이어받기(방 꺼짐)
  const s3 = { queue: [], userStopped: {}, macJobs: { m1: { mid: 'm1', state: 'done', room: 'abcd0001', tid: 't1', project: 'demo', title: 'x', result: '✅', doneAt: new Date().toISOString() } } };
  board.queueMacRelay([], s3, Date.now());
  assert.deepEqual(s3.queue[0].lock, { paths: [] }, '맥 결과 새 방도 잠금');
  // 승인 일 머리글 — 다시 제안 말고 ⏸
  const log = process.env.FAKE_BG_LOG; try { fs.unlinkSync(log); } catch (_) {}
  const proj = board.loadProjects().find((p) => p.key === 'demo');
  await board.startQueuedNow({ qid: 'qa', project: 'demo', task: '칸', title: '칸', by: { role: 'member', job: 'designer', user: 'des', name: '디' }, lock: { paths: [] }, approvedBy: '__OWNER__', createdAt: new Date().toISOString() }, proj);
  const a = JSON.parse(fs.readFileSync(log, 'utf8').trim().split('\n').pop());
  assert.match(a[a.length - 1], /다시 제안으로 넣지도 말고/);
});
