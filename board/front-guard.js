#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');

function deny(why) { process.stderr.write('바로 진행 범위: ' + why + ' — 이 부분은 고치지 말고 상황판에 제안으로 넘기세요(일 글 머리의 안내대로)\n'); process.exit(2); }
let cfg, inp;
try { cfg = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')); } catch (_) { deny('범위 설정을 읽지 못함'); }
try { inp = JSON.parse(fs.readFileSync(0, 'utf8')); } catch (_) { deny('도구 입력을 읽지 못함'); }
let r;
try { r = require('./front-scope').toolCheck(cfg, String(inp.tool_name || ''), inp.tool_input, inp.cwd || cfg.dir); } catch (e) { r = { ok: false, why: '검사 오류 ' + String(e && e.message).slice(0, 80) }; }
try {
  fs.appendFileSync(process.argv[2].replace(/\.json$/, '.log'), JSON.stringify({ at: new Date().toISOString(), sid: String(inp.session_id || '').slice(0, 40), agent: inp.agent_id ? 1 : undefined, tool: String(inp.tool_name || '').slice(0, 60), ok: r.ok, why: r.ok ? undefined : r.why, p: r.path ? String(r.path).slice(0, 200) : undefined }) + '\n');
} catch (_) { /* 기록 실패가 판정을 바꾸지는 않음 */ }
if (!r.ok) deny(r.why + (r.path ? ' (' + String(r.path).slice(0, 120) + ')' : ''));
process.exit(0);
