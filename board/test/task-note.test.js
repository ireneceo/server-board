// 방 카드 «맡긴 일» — 상황판이 [할 일] 뒤·요청 앞에 붙인 안내 글이 요청 자리에 나오지 않게
//   안내 글은 상황판이 실제로 만드는 함수에서 그대로 받아 대조한다 — 문구를 바꾸고 asked.js NOTE_RE 를 안 고치면 여기서 깨진다
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { loadBoard } = require('./sandbox');
const askText = require('../asked');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const reSrc = html.match(/var NOTE_RE = (\/.*\/);/)[1];
const askedOf = new Function('var NOTE_RE = ' + reSrc + ';' + html.match(/function askedOf\(fp\) \{.*\}/)[0] + '; return askedOf;')();
const ASKS = ['[__OWNER__ 12-21 09:10] 맥 앱이 안 열려요\n- 첫 줄\n\n- 둘째', '- 줄표로 시작하는 요청', '[이 일: 단계 2/2 를 먼저 봐 줘] 버튼 색', '[재발 3번째] 또 안 돼요', '[데이터 잠금] 화면 고치기', '사과 고치기'];

test('화면 NOTE_RE = asked.js NOTE_RE (한 글자도 다르지 않게)', () => assert.equal(reSrc, String(askText.NOTE_RE)));

for (const lang of ['ko', 'en']) test('상황판 안내 글을 모두 빼고 요청만 — ' + lang, async () => {
  const { board, sb } = loadBoard({ lang });
  const dir = path.join(sb.root, 'proj'), git = (...a) => execFileSync('git', ['-C', dir].concat(a));
  fs.writeFileSync(path.join(dir, 'vs.json'), JSON.stringify({ paths: ['src'], nowPaths: ['auth'], fastNote: '빌드 1번\n\n- 화면 1번', batch: '전체' }));
  git('init', '-q'); git('add', '-A'); git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'a');
  const proj = { key: 'demo', name: 'Demo', dir, verifySplit: 'vs.json' };
  const st = board.loadState(); st.verifySplit = { demo: { on: true } }; board.saveState(st);
  const by = { by: { name: '민수', role: 'designer', job: 'designer', title: '팀장' }, approvedBy: '__OWNER__', sourceText: 'x' };
  const verify = (await board.verifyStartNote(proj, { task: 'x', title: 'x' })).note;
  const lane = await board.laneNote(proj), bundle = board.bundleNote(Object.assign({ bundle: true }, proj), {});
  const ck = (c) => board.checkHead({ task: 'x', check: Object.assign({ evidence: '커밋 [abc] «다른 일»' }, c) });
  const notes = {
    lane, bundle, laneBundle: bundle + lane + verify, verify, by: board.byNote(by), direct: board.directHeader({ direct: { paths: ['src/a'] } }, proj), lock: board.lockHeader(proj, {}), lockOk: board.lockHeader(proj, by),
    chain: board.chainNote({ chain: { n: 2, of: 3, from: 'abcdef12' }, task: 'x' }), chainLast: board.chainNote({ chain: { n: 2, of: 2 }, task: 'x' }),
    need: ck({ verdict: 'needed' }), redo: ck({ verdict: 'done', redo: true }), go: ck({ verdict: 'done', decided: 'go' }), unsure: ck({ verdict: 'done' }), repeat: ck({ verdict: 'needed', repeat: 2 }),
  };
  for (const k in notes) assert.ok(notes[k], k + ' 안내 글이 비었음');
  const all = notes.verify + notes.by + notes.direct + notes.lock + notes.chain + notes.repeat;
  const mark = lang === 'en' ? '[Task]' : '[할 일]';
  for (const ask of ASKS) for (const n of ['', all].concat(Object.values(notes))) {
    const full = '[머리]\n- 규칙\n\n' + mark + '\n' + n + ask;
    assert.equal(askedOf(full), ask);
    assert.equal(askText.bare(n + ask), ask);
    const lite = board.liteRoom({ id: 'dddddddd', status: { code: 'done' }, firstPrompt: full, lastReport: '' });
    assert.equal(askedOf(lite.firstPrompt), ask);   // 400자로 줄여도 요청이 남음
    assert.equal(board.askedFor('dddddddd', full), ask);   // 🤖 AI 테스트에 넘기는 «처음 요청»
  }
  // 묶음 배정 글은 요청들이 든 본문이라 남김(화면은 «맡긴 일» 줄을 안 만듦)
  const batch = lang === 'en' ? '[Board — batch of 2 small, separate tasks]\n- x' : '[상황판 묶음 배정 — 서로 다른 작은 일 2건]\n- x';
  assert.equal(askedOf(mark + '\n' + notes.verify + batch), batch);
});
