'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

for (const [id, cls, sel] of [
  ['tm-mac-row', 'tm-chk', '.teambox .tm-chk'], ['tm-runner-row', 'tm-chk', '.teambox .tm-chk'],
  ['n-each', 'neach', '.neach'], ['n-devs', 'nrow', '.langbox .nrow'], ['n-ph-warn', 'rhint', '.rhint'],
]) {
  test('#' + id + ' 은 hidden 이면 안 보인다', () => {
    const tag = (html.match(new RegExp('<[^>]*id="' + id + '"[^>]*>')) || [''])[0];
    assert.match(tag, new RegExp('class="[^"]*\\b' + cls + '\\b'));
    assert.match(tag, /\shidden\b/);
    const rule = [...html.matchAll(/([^{}]+)\{\s*display:\s*none(?:\s*!important)?;?\s*\}/g)]
      .some((m) => m[1].replace(/\/\*[\s\S]*?\*\//g, '').split(',').some((s) => s.trim() === sel + '[hidden]'));
    assert.ok(rule, sel + '[hidden] { display: none } 이 없음');
  });
}
