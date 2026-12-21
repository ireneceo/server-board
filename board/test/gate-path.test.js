'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const gate = require('../gate');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-path-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ gate: { projects: {
  demo: { on: true, except: ['/api/webhooks/', '/agent/', '/.well-known/assetlinks.json', 'ua:Slackbot'] },
} } }));
gate.init({ boardDir: dir, secretsDir: path.join(dir, 'secrets'), loadProjects: () => [{ key: 'demo', devUrl: 'https://dev.demo.test' }], personOf: () => null, canSee: () => false });
const why = (uri, ua) => gate.decide({ host: 'dev.demo.test', uri, ua, testHdr: '', cookie: '' }).why;

test('깨끗한 주소 — 예외·봇 그대로', () => {
  assert.equal(why('/api/webhooks/stripe?x=1'), 'except');
  assert.equal(why('/agent/qnote/x'), 'except');
  assert.equal(why('/.well-known/acme-challenge/abc'), 'always');
  assert.equal(why('/post/1', 'Slackbot 1.0'), 'bot');
  assert.equal(why('/%EC%95%88%EB%85%95', 'Slackbot'), 'bot');   // 한글 주소는 정상
  assert.equal(why('/admin'), 'login');
  assert.equal(why('/api/x', 'Slackbot'), 'login');
});

test('«..»·«%2e»·«//»·인코딩된 구분자 — 로그인', () => {
  for (const u of ['/api/webhooks/../admin', '/api/webhooks/%2e%2e/admin', '/api/webhooks/%2E%2E/admin', '/agent/%2e%2e/qnote/x', '/agent/./../api/x',
    '/api/webhooks/..%2fadmin', '/api/webhooks/..%5cadmin', '/api/webhooks/%252e%252e/admin', '/.well-known/acme-challenge/../../api/x', '/api/webhooks/%zz'])
    assert.equal(why(u), 'login', u);
  for (const u of ['//api/x', '/x/../api/y', '/x/%2e%2e/api/y', '/x//../api/y', '/x/.', '/x\\..\\api'])
    assert.equal(why(u, 'Slackbot'), 'login', u);
});

test('cleanPath', () => {
  assert.equal(gate.cleanPath('/a/b?q=../x'), '/a/b');
  assert.equal(gate.cleanPath('/a/../b'), null);
  assert.equal(gate.cleanPath('a/b'), null);
});
