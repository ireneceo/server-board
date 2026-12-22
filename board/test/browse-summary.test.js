// 🤖 밤새 AI 테스트 요약 정리
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadBoard } = require('./sandbox');

const { board, sb } = loadBoard({ projects: undefined });
test.after(() => sb.cleanup());

const REAL = '✅ 완료 — AI 자동 테스트: 통과 3 · 문제 0 · 못 봄 2\n' +
  '## 항목 1 | 방 9436781e\n- 1 | 못 봄 | http://localhost:8800 | - | 인증 앱 필요\n' +
  '## 항목 4 | 방 3c80d87c\n- 1 | 못 봄 | http://localhost:8800 | - | 재발 전엔 확인 불가\n' +
  '## 항목 5 | 방 e9480692\n- 1 | 통과 | http://localhost:8800 | 5-1-d.png | ✍ 칸 보임\n' +
  '## 사람이 볼 것\n- 사람 | http://localhost:8800 | «🔎 서버 파일» 에서 찾기 → 받기 → zip\n- 사람 | http://localhost:8800 | ✍ 에 상황판 주소를 적으면 서버 AI 테스트로 가는지\n' +
  '## 주변 화면\n- 깨짐 없음';

test('공통 절은 마지막 항목 블록에 들어가지 않음', () => {
  const b5 = board.browseBlock(REAL, 5);
  assert.ok(!/서버 파일/.test(b5), '항목 5 블록에 공통 절 줄이 없어야 함');
  assert.ok(!/주변 화면|깨짐 없음/.test(b5));
  assert.deepEqual(board.browseHuman(b5), []);
  assert.match(b5, /✍ 칸 보임/, '자기 결과표 줄은 그대로');
});

test('공통 절 줄 — 주소가 여러 항목에 있으면 어느 일에도 안 붙임 · «항목 k» 라고 적었거나 한 항목에만 있으면 그 항목', () => {
  const sh = board.browseHumanShared(REAL);
  assert.equal(sh.length, 2);
  assert.deepEqual(sh.map((h) => board.browseSharedOwner(REAL, h)), [0, 0], 'localhost 는 세 항목에 다 있음 → 못 가림');
  const rep2 = '## 항목 1 | 방 a\n- 1 | 통과 | https://d/p1 | x | y\n## 항목 2 | 방 b\n- 1 | 통과 | https://d/p2 | x | y\n## 사람이 볼 것\n- 사람 | https://d/p2 | 휴대폰\n- 사람 | https://d/p1 | 항목 2 의 프린터';
  const s2 = board.browseHumanShared(rep2);
  assert.equal(board.browseSharedOwner(rep2, s2[0]), 2, '주소가 항목 2 에만');
  assert.equal(board.browseSharedOwner(rep2, s2[1]), 2, '«항목 2» 라고 적음');
  // 항목 안 ### 사람이 볼 것 은 그 항목 것
  const rep3 = '## 항목 1 | 방 a\n- 1 | 못 봄 | https://d/p1 | - | 실기기\n### 사람이 볼 것\n- 사람 | https://d/p1 | 폰에서\n## 항목 2 | 방 b\n- 1 | 통과 | https://d/p2 | x | y';
  assert.deepEqual(board.browseHuman(board.browseBlock(rep3, 1)), [{ url: 'https://d/p1', what: '폰에서' }]);
  assert.deepEqual(board.browseHuman(board.browseBlock(rep3, 2)), []);
});

test('묶음 일 글 — 사람이 볼 것은 항목 안에 쓰라고 함', () => {
  const t = board.browseBulkTask({ key: 'demo', name: 'Demo' }, [{ r: { id: 'abcd0001', name: '일', lastReport: '✅' }, links: [{ url: 'https://d/p1' }] }], { auto: true });
  assert.match(t, /### 사람이 볼 것/);
  assert.match(t, /맨 끝에 여러 항목 것을 모은/);
});

test('상황판 자체(server) 일은 자동 테스트 기본 끔 — 한 번만, 다시 켜면 그대로', async () => {
  const projects = [{ key: 'server', name: 'Server', dir: sb.root }, { key: 'demo', name: 'Demo', dir: sb.root }];
  fs.writeFileSync(path.join(sb.home, 'dev-server', 'projects.json'), JSON.stringify(projects));
  fs.writeFileSync(path.join(sb.root, 'bin', 'browse'), '#!/bin/sh\n', { mode: 0o755 });
  await board.browseAutoTick({ rooms: [] }, projects, Date.now());
  let st = board.loadState();
  assert.ok(st.browseAutoOff && st.browseAutoOff.server, 'server 꺼짐');
  assert.ok(!st.browseAutoOff.demo, '다른 솔루션은 그대로');
  delete st.browseAutoOff.server; board.saveState(st);   // 주인이 다시 켬
  await board.browseAutoTick({ rooms: [] }, projects, Date.now());
  assert.ok(!board.loadState().browseAutoOff.server, '다시 켠 것은 또 끄지 않음');
});

test('💻 내 컴퓨터 크롬 — 한 번도 안 고른 서버(업데이트한 다른 서버)는 꺼짐 · 켠 서버만 나옴 (12-22)', () => {
  const fs = require('fs'), path = require('path');
  fs.mkdirSync(path.join(sb.dir, 'runner'), { recursive: true });
  for (const n of ['dev-chrome.sh', 'dev-chrome.ps1']) fs.writeFileSync(path.join(sb.dir, 'runner', n), '#\n');
  const own = { role: 'owner', user: 'owner' };
  for (const [mr, on] of [[undefined, false], [{ seenAt: '2026-12-14T00:00:00Z' }, false], [{ off: true }, false], [{ off: false }, true]]) {
    const st = board.loadState(); if (mr) st.macRunner = mr; else delete st.macRunner; board.saveState(st);
    assert.equal(board.macUse(board.loadState()), on, JSON.stringify(mr));
    const v = board.runnerView(board.loadState(), own);
    assert.equal(v.on, on); if (!on) assert.equal(v.off, true, '⚙ 설정에서 켤 수 있게');
  }
});

test('💻 내 컴퓨터 크롬 끄기 — 칸 자료 on:false · AI 가 넘기는 길 없음', () => {
  const st = board.loadState(); st.macRunner = { off: true }; board.saveState(st);
  const v = board.runnerView(board.loadState(), { role: 'owner', user: 'owner' });
  assert.equal(v.on, false);
  assert.equal(board.macUse(board.loadState()), false);
  const card = [{ aid: 'todoabc', title: '시험 카드', steps: ['하나'] }];
  assert.doesNotMatch(board.browseTodoBulkTask({ key: 'demo', name: 'Demo' }, card), /맥 크롬|Mac Chrome|mac-jobs/);
  const s2 = board.loadState(); s2.macRunner = { off: false }; board.saveState(s2);
  assert.match(board.browseTodoBulkTask({ key: 'demo', name: 'Demo' }, card), /맥 크롬에 넘김 b|to Mac Chrome b/);
  const s3 = board.loadState(); s3.macRunner = { off: true }; board.saveState(s3);
});

test('밤새 요약 — 결론 줄·닫기·문제 문장 고르기·한 일 한 칸', () => {
  const h = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const fn = h.slice(h.indexOf('function browseProbLine'), h.indexOf('function browseMorning'));
  const pick = new Function(fn + '; return browseProbLine;')();
  assert.match(pick('주문 유형 바로 아래에 포장 설정이 붙어 있습니다. 위쪽 카드는 나란히 놓였습니다. 그런데 카드 아래에 약 640px 빈칸이 남아 있습니다.'), /^카드 아래에 약 640px 빈칸/);
  assert.match(pick('보고에 적힌 주소를 열면 «This page does not exist» 가 나옵니다. 실제 주소는 …'), /does not exist/);
  const m = h.slice(h.indexOf('function browseMorning'), h.indexOf('function browseAutoTestChk'));
  assert.match(m, /👉 할 일/); assert.match(m, /할 일 없음 — 모두 보고대로/);
  assert.match(m, /K\('닫기'/); assert.ok(!/K\('봤어요'/.test(m), '«봤어요» 단추 없음');
  assert.match(m, /if \(t\.problem\) c\.prob\+\+; else if \(hu\)/, '문제 > 직접 볼 것 > 문제없음 한 칸만');
});
