'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
// 경로 낱말(linkPaths)이 있는 설정이 필요해 뽑는 부분만 떼어 돌린다
const s = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const line = (n) => s.split('\n').find((x) => x.startsWith('const ' + n + ' ='));
const links = new Function('CONFIG', 'PORT', 'reEsc', 'openAsUrl',
  ['HIDE_LINK_RE', 'LINK_PATH_RE', 'AS_TAG_RE'].map(line).join('\n') +
  s.slice(s.indexOf('function parseAsTag'), s.indexOf('function devLoginSecret')) +
  s.slice(s.indexOf('const LINKS_MAX'), s.indexOf('const AS_TAG_RE =')) + '; return extractLinks;')(
  { linkPaths: ['pos', 'tasks'] }, 8800, (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), () => null);
const D = 'https://dev.demo.test';
const urls = (t) => links(t, { key: 'demo', devUrl: D }).map((x) => x.url);

test('짧은 주소(백틱) 뒤 조사 — 실제로 틀렸던 세 모양', () => {
  assert.deepEqual(urls('- 실제 로그인 화면 주소는 `/pos`입니다.'), [D + '/pos']);
  assert.deepEqual(urls('- **확인:** 개발서버에서 `/pos`를 열면 정상'), [D + '/pos']);
  assert.deepEqual(urls('- 확인 — 앞서 고친 `/pos/purchase-orders`는 새 발주 화면'), [D + '/pos/purchase-orders']);
  assert.deepEqual(urls('- **/pos**는 로그인 화면'), [D + '/pos']);
});

test('전체 주소 뒤 조사', () => {
  for (const j of ['를', '는', '입니다.', '에서', '에서는', '으로', '와', '의', ':', '(로그인 화면)']) assert.deepEqual(urls('- ' + D + '/pos' + j + ' 확인'), [D + '/pos'], j);
  assert.deepEqual(urls('`' + D + '/tasks?tab=a&id=12`에서 확인'), [D + '/tasks?tab=a&id=12']);
  assert.deepEqual(urls('**' + D + '/pos**를 확인'), [D + '/pos']);
  assert.deepEqual(urls(D + '를 확인'), [D]);
  assert.deepEqual(urls(D + '/에서 확인'), [D + '/']);
});

test('한글이 정말 든 주소는 그대로', () => {
  for (const p of ['/메뉴/비빔밥', '/wiki/고양이', '/wiki/이', '/tasks?q=회의', '/tasks?q=가', '/메뉴는', '/blog/2026-새소식', '/blog/a-가', '/wiki/수원_(도시', '/pos/메뉴판', '/tasks#할일', '/tasks/3단계'])
    assert.deepEqual(urls('- ' + D + p + ' 확인'), [D + p], p);
});

test('«확인할 곳» 절이 있으면 그 절만 · 없으면 전체', () => {
  const rep = ['✅ 완료: 고침', '- **원인:** 보고의 «확인할 곳»에 `/tasks/old` 가 적혀 있었음', '- **확인:** `/pos`를 열면 정상', '', '**확인할 곳**', '- ' + D + '/tasks/1 — 목록 [as=owner ws=6]', '', '**근거**', '- ' + D + '/tasks/2'].join('\n');
  assert.deepEqual(urls(rep), [D + '/tasks/1']);
  assert.equal(links(rep, { key: 'demo', devUrl: D })[0].as, 'owner');
  for (const h of ['## 확인할 곳', '확인할 곳:', '### «확인할 곳»', '- **확인할 곳**', '**Where to check**']) assert.deepEqual(urls('`/pos`를 확인\n' + h + '\n- ' + D + '/tasks/1'), [D + '/tasks/1'], h);
  assert.deepEqual(urls('`/pos`를 확인\n확인할 곳: ' + D + '/tasks/1 — 목록'), [D + '/tasks/1']);
  assert.deepEqual(urls('`/pos`를 확인\n**확인할 곳**\n- 없음(기록만)'), [D + '/pos']);
  assert.deepEqual(urls('⏸ 답 필요\n' + D + '/pos 확인'), [D + '/pos']);
});
