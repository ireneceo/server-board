// 서버 창·방 안에서 친 카드 명령 감지 → «했어요» 대신 보내기
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { loadBoard } = require('./sandbox');

const { board, sb } = loadBoard();
test.after(() => sb.cleanup());
const LOG = path.join(sb.home, '.local/state/dev-board/cmd.log');
const ROOM = 'abcd0001', SID = 'aaaa0001-0000-0000-0000-000000000000';
const proj = path.join(sb.root, 'proj');
const h = (line) => crypto.createHash('sha256').update(line.replace(/^\s*!\s*/, '').replace(/\s+/g, '').slice(0, 40)).digest('hex').slice(0, 16);
const writeLog = (rows) => { fs.mkdirSync(path.dirname(LOG), { recursive: true }); fs.writeFileSync(LOG, rows.map((r) => Math.floor(r.at / 1000) + '\t' + r.code + '\t' + h(r.cmd)).join('\n') + '\n'); };
const ago = (m) => new Date(Date.now() - m * 60e3).toISOString();

test('명령 줄 고르기 — «!» 떼기 · 여러 줄 · 접속·방 열기 줄 빼기', () => {
  const g = board.cmdLines({ terminal: ['ssh dev', 'ssh -p 2222 owner@1.2.3.4', 'claude attach abcd0001', '! node scripts/x.js --bless', "printf 'a=1\\n' | sudo tee /etc/x.conf\nsudo sysctl --system", 'cd /opt/app', 'exit'] });
  assert.deepEqual(g, ['nodescripts/x.js--bless', "printf'a=1\\n'|sudotee/etc/x.conf", 'sudosysctl--system']);
});

test('서버 창 기록 — 올린 뒤 실행만 · 줄 전부 · 종료 코드', () => {
  const a = { createdAt: ago(10), terminal: ['sudo apt install -y x', 'sudo systemctl reload nginx'] };
  const rows = (list) => list.map((r) => ({ at: r.at, code: r.code, h: h(r.cmd) }));
  assert.equal(board.cmdRunState(a, null, rows([{ at: Date.now() - 20 * 60e3, code: 0, cmd: 'sudo apt install -y x' }, { at: Date.now(), code: 0, cmd: 'sudo systemctl reload nginx' }])), null, '올리기 전 실행은 안 셈');
  assert.equal(board.cmdRunState(a, null, rows([{ at: Date.now(), code: 0, cmd: 'sudo apt install -y x' }])), null, '한 줄만 함');
  const ok = board.cmdRunState(a, null, rows([{ at: Date.now() - 60e3, code: 0, cmd: 'sudo apt install -y x' }, { at: Date.now(), code: 0, cmd: 'sudo  systemctl reload nginx' }]));
  assert.equal(ok.code, 0); assert.equal(ok.room, false); assert.equal(ok.n, 2);
  const bad = board.cmdRunState(a, null, rows([{ at: Date.now(), code: 0, cmd: 'sudo apt install -y x' }, { at: Date.now(), code: 1, cmd: 'sudo systemctl reload nginx' }]));
  assert.equal(bad.code, 1);
});

function transcript(lines) {
  const f = board.transcriptPath(proj, SID);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, lines.map((l) => JSON.stringify({ type: 'user', message: { role: 'user', content: '<bash-input>' + l.cmd + '</bash-input>' }, timestamp: l.at, sessionId: SID })).join('\n') + '\n');
}

test('방 안 «!» — «!» 없이 올라온 할 일 명령도(화면은 «!» 로 안내) 방에서 치면 함', () => {
  transcript([{ cmd: ' bash /opt/app/scripts/set-env.sh social', at: ago(1) }]);
  const r = { id: ROOM, sessionId: SID, cwd: proj };
  assert.equal(board.todoRanInRoom({ createdAt: ago(5), terminal: ['bash /opt/app/scripts/set-env.sh social'] }, r), true);
  assert.equal(board.todoRanInRoom({ createdAt: ago(0.5), terminal: ['bash /opt/app/scripts/set-env.sh social'] }, r), false, '올리기 전');
  assert.equal(board.todoRanInRoom({ createdAt: ago(5), terminal: ['bash /opt/app/scripts/set-env.sh social', 'bash /opt/app/scripts/other.sh go'] }, r), false, '둘 중 하나만');
});

test('shellTick — 서버 창에서 오류 없이 → 할 일 «다 했어요»·방 질문 답 · 오류면 표시만 · 방 없는 질문은 표시만 · 한 번만', async () => {
  process.env.FAKE_AGENTS = JSON.stringify([{ id: ROOM, kind: 'background', sessionId: SID, cwd: proj, name: '서버 설정', status: 'idle', startedAt: 1 }]);
  board.resetAgentsCache();
  transcript([]);
  const st = board.loadState();
  st.asks = {
    todo1: { aid: 'todo1', kind: 'todo', project: 'demo', room: ROOM, sessionId: SID, title: '열쇠 넣기', question: '', steps: ['붙여 넣기'], terminal: ['sudo /opt/x/set-key.sh'], links: [], then: '들어갔는지 확인', options: [], createdAt: ago(10) },
    ask1: { aid: 'ask1', project: 'demo', room: ROOM, sessionId: SID, title: 'BBR 바꾸기', question: 'q', act: true, terminal: ['sudo sysctl -w net.ipv4.tcp_congestion_control=bbr'], options: [], createdAt: ago(10) },
    ask2: { aid: 'ask2', project: 'demo', room: 'ffff0002', title: '오류 난 것', question: 'q', terminal: ['sudo systemctl reload nginx'], options: [], createdAt: ago(10) },
    ask3: { aid: 'ask3', project: 'demo', room: null, title: '방 없는 것', question: 'q', terminal: ['sudo mysql -e "CREATE DATABASE x"'], options: [], createdAt: ago(10) },
    ask4: { aid: 'ask4', project: 'demo', room: ROOM, title: '아직 안 친 것', question: 'q', terminal: ['sudo reboot now please'], options: [], createdAt: ago(10) },
    ask5: { aid: 'ask5', project: 'demo', room: ROOM, sessionId: SID, title: '명령 + 정할 것', question: 'q', recommend: '① 가', terminal: ['sudo docker exec app cleanup --apply'], options: [], createdAt: ago(10) },
  };
  st.queue = []; board.saveState(st);
  writeLog([
    { at: Date.now() - 20e3, code: 0, cmd: 'sudo docker exec app cleanup --apply' },
    { at: Date.now() - 60e3, code: 0, cmd: 'sudo /opt/x/set-key.sh' },
    { at: Date.now() - 50e3, code: 0, cmd: 'sudo sysctl -w net.ipv4.tcp_congestion_control=bbr' },
    { at: Date.now() - 40e3, code: 1, cmd: 'sudo systemctl reload nginx' },
    { at: Date.now() - 30e3, code: 0, cmd: 'sudo mysql -e "CREATE DATABASE x"' },
  ]);
  const calls = [], of = global.fetch;
  global.fetch = async (u, o) => { calls.push({ u: String(u).replace(/^http:\/\/[^/]+/, ''), b: JSON.parse(o.body) }); return { ok: true, json: async () => ({ ok: true }) }; };
  try {
    await board.shellTick();
    const urls = calls.map((c) => c.u);
    assert.deepEqual(urls, ['/api/todos/done', '/api/rooms/' + ROOM + '/reply', '/api/asks/answered'], JSON.stringify(calls));
    assert.equal(calls[0].b.tid, 'todo1'); assert.match(calls[0].b.note, /서버 창/);
    assert.equal(calls[1].b.when, 'after'); assert.match(calls[1].b.text, /^했어요 — /);
    assert.equal(calls[2].b.aid, 'ask1');
    const s2 = board.loadState().asks;
    assert.equal(s2.ask2.shellRun.code, 1, '오류 표시');
    assert.equal(s2.ask3.shellRun.code, 0, '방 없는 질문은 표시만'); assert.equal(s2.ask3.shellRun.unsent, true);
    assert.equal(s2.ask4.shellRun, undefined);
    assert.equal(s2.ask5.shellRun.decide, true, '정할 것이 같이 있으면 대신 보내지 않고 표시만');
    // 다시 돌려도 같은 실행은 또 보내지 않음(기록 파일 그대로 · 30초 안)
    calls.length = 0; await board.shellTick(); assert.equal(calls.length, 0);
    writeLog([{ at: Date.now() - 40e3, code: 1, cmd: 'sudo systemctl reload nginx' }, { at: Date.now(), code: 0, cmd: 'sudo systemctl reload nginx' }]);
    await board.shellTick();
    assert.ok(calls.some((c) => c.u === '/api/rooms/ffff0002/reply'), JSON.stringify(calls));
  } finally { global.fetch = of; delete process.env.FAKE_AGENTS; board.resetAgentsCache(); }
});
