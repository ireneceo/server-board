'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { loadBoard } = require('./sandbox');
const { board, sb } = loadBoard();
const FILE = path.join(sb.dir, 'log', 'asked.jsonl');
const OWNER = { role: 'owner', user: 'owner', projects: ['*'] };
const find = (q, who) => board.boardSearch(who || OWNER, new URLSearchParams({ q, p: 'demo' }));
const sid = (id) => id + '-0000-4000-8000-000000000000';
const done = (st, id, name) => { st.completed[sid(id)] = { sessionId: sid(id), id, name, project: 'demo', startedAt: null, confirmedAt: '2026-12-22T00:00:00Z', report: '✅ 완료', links: [] }; };

test('대기열에 넣은 글 → 방 시작 → 완료·대화 기록 없음: 원글로 찾힘', async () => {
  const st = board.loadState();
  st.queue.push({ qid: 'q1', project: 'demo', task: '무지개떡 주문 화면을\n고쳐 줘', title: '주문 화면', createdAt: new Date().toISOString() });
  board.saveState(st);
  assert.match(fs.readFileSync(FILE, 'utf8'), /무지개떡/);
  const r = await board.startQueuedNow(st.queue[0], board.loadProjects()[0]);
  assert.ok(r.ok, r.err); assert.equal(r.id, 'deadbeef');
  const s2 = board.loadState(); done(s2, 'deadbeef', '주문 화면'); board.saveState(s2); board.resetAgentsCache();
  const f = await find('무지개떡');
  assert.equal(f.total, 1); assert.equal(f.items[0].id, 'deadbeef'); assert.match(f.items[0].hit, /무지개떡 주문 화면을 고쳐 줘/);
  assert.equal(f.loose.length, 0, '방이 생긴 글은 따로 안 보임');
});

test('대기열에서 뺀 글도 남음 · 덧붙인 말 포함 · 못 보는 사람에겐 안 보임', async () => {
  const st = board.loadState();
  st.queue.push({ qid: 'q2', project: 'demo', task: '수박화채 메뉴 추가', title: '메뉴', createdAt: new Date().toISOString() });
  board.saveState(st);
  assert.equal((await find('수박화채')).loose.length, 0, '아직 대기 중');
  st.queue.find((q) => q.qid === 'q2').task += '\n얼음도'; board.saveState(st);
  st.queue = st.queue.filter((q) => q.qid !== 'q2'); board.saveState(st);
  const f = await find('수박화채 얼음도');
  assert.equal(f.loose.length, 1); assert.equal(f.loose[0].end, 'removed');
  assert.equal((await find('수박화채', { role: 'member', user: 'x', projects: ['other'] })).loose.length, 0);
});

test('답·이어서는 시킨 일이 아니라 안 쌓음 · 같은 글은 한 번만', () => {
  const st = board.loadState();
  st.queue.push({ qid: 'q3', project: 'demo', task: '답입니다', resumeSessionId: 'S1', createdAt: new Date().toISOString() });
  board.saveState(st); const n = fs.statSync(FILE).size; board.saveState(st);
  assert.equal(fs.statSync(FILE).size, n); assert.doesNotMatch(fs.readFileSync(FILE, 'utf8'), /답입니다/);
});

test('지난 접수 기록에서 되살림 · 한 번만 · 묶음 방은 대화 기록으로 이음 · 선검사 줄은 뺌', () => {
  const dir = fs.mkdtempSync(path.join(sb.root, 'old-')), t = Date.parse('2026-11-01T00:00:00Z');
  const L = (o) => JSON.stringify(o) + '\n';
  fs.writeFileSync(path.join(dir, '2026-11-01.log'),
    L({ at: new Date(t + 40).toISOString(), action: 'queue-add', project: 'demo', task: '첫째 일 원문입니다' })
    + L({ at: new Date(t + 900).toISOString(), action: 'queue-add', project: 'demo', task: '둘째 일 원문입니다 길게' })
    + L({ at: new Date(t + 60000).toISOString(), action: 'queue-auto-start', project: 'demo', name: '첫째', qid: t.toString(36), ok: true, id: 'aaaaaaaa' }));
  const A = require('../asked'), a = A.open(path.join(dir, 'asked.jsonl'));
  assert.deepEqual(a.fillFromLogs(dir), { items: 2, rooms: 1 });
  assert.equal(a.of('aaaaaaaa'), '첫째 일 원문입니다'); assert.equal(a.loose(new Set()).length, 1);
  a.fillFromPrompts([{ room: 'bbbbbbbb', project: 'demo', text: '[상황판 묶음 배정 — 2건]\n### 1. x\n둘째 일 원문입니다 길게' }, { room: 'cccccccc', project: 'demo', text: '[시작 전 선검사] 필요함 — 근거\n터미널 일' }]);
  const b = A.open(path.join(dir, 'asked.jsonl'));   // 다시 켜도 그대로
  assert.equal(b.fillFromLogs(dir), null); assert.equal(b.of('bbbbbbbb'), '둘째 일 원문입니다 길게'); assert.equal(b.of('cccccccc'), '터미널 일'); assert.equal(b.loose(new Set()).length, 0);
});
