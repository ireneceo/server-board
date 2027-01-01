#!/usr/bin/env bash
# 배포 중 무거운 검사 막기 시험 — bash bin/deploy-busy.test.sh (실제 배포 잠금·자리표는 건드리지 않음)
set -u
B=$(cd "$(dirname "$0")" && pwd); T=$(mktemp -d); trap 'kill $DP 2>/dev/null; rm -rf "$T"' EXIT
LIST=$B/../board/heavy-checks.list; [ -f "$LIST" ] || LIST=$B/../../board/heavy-checks.list
mkdir -p $T/board $T/pos $T/work; cp "$LIST" $T/board/
echo '[{"key":"pos","name":"POS","dir":"'$T/pos'"},{"key":"work","name":"Work","dir":"'$T/work'","heavyChecks":["\\bnode\\s+scripts/big\\.js"]}]' > $T/projects.json
export DEPLOY_BUSY_BOARD=$T/board DEPLOY_BUSY_PROJECTS=$T/projects.json; unset CLAUDE_JOB_DIR; DP=
pass=0; fail=0
ok() { if [ "$2" = "$3" ]; then pass=$((pass+1)); echo "  ✓ $1"; else fail=$((fail+1)); echo "  ✗ $1 — 기대 [$3] 실제 [$2]"; fi; }
hook() { python3 -c 'import json,sys;print(json.dumps({"tool_name":"Bash","cwd":sys.argv[1],"tool_input":{"command":sys.argv[2]}}))' "$1" "$2" | python3 -I $B/mem-slot-guard 2>$T/err; echo $?; }
lock() { sleep 300 & DP=$!; echo '{"key":"pos","runId":"d1","pid":'$DP',"procStart":"'$(awk '{print $22}' /proc/$DP/stat)'","at":"2026-12-26T18:02:00Z"}' > $T/board/deploy.lock; }
HC='node scripts/health-check.js --quiet'

echo "1. 배포가 없을 때 — 다 통과"
ok "health-check" "$(hook $T/pos "$HC")" 0
echo "2. 배포 중 — 새 무거운 검사 막힘"
lock
ok "같은 폴더 health-check" "$(hook $T/pos "$HC")" 2
ok "막은 말에 기다리는 법" "$(grep -c 'deploy-busy wait && ' $T/err)" 1
ok "다른 솔루션도(DB 접속을 나눠 씀)" "$(hook $T/work "$HC")" 2
ok "verify-all" "$(hook $T/pos 'cd dev && node scripts/verify-all.js --full')" 2
ok "e2e 묶음(자리표를 써도)" "$(hook $T/work "$B/mem-slot run c 100 -- node scripts/e2e/run.js --suite all")" 2
ok "기다렸다 도는 검사" "$(hook $T/pos "until ! pgrep -f x; do sleep 5; done; $HC")" 2
ok "bash -c 안" "$(hook $T/pos "timeout 900 bash -c '$HC'")" 2
ok "솔루션이 더한 검사" "$(hook $T/work 'node scripts/big.js')" 2
ok "한 분야만은 됨" "$(hook $T/pos 'node scripts/health-check.js --category=auth')" 0
ok "문법 확인은 됨" "$(hook $T/pos 'node --check scripts/health-check.js')" 0
ok "글로 찾기는 됨" "$(hook $T/pos 'grep -n "node scripts/health-check.js" README.md; git log -- scripts/health-check.js')" 0
ok "배포를 기다렸다 하기는 됨" "$(hook $T/pos "$B/deploy-busy wait && $HC")" 0
echo "3. 자리표 — 무거운 검사는 배포가 끝난 뒤 시작 · 가벼운 일은 바로"
export MEM_SLOT_DIR=$T/slot MEM_SLOT_STEP=1 MEM_SLOT_SWAP_FREE_MIN=0 MEM_SLOT_PSI_FILE=/dev/null MEM_SLOT_LOW_LIST=/dev/null
mkdir -p $T/work/scripts/e2e; echo 'require("fs").writeFileSync(process.argv[2],"1")' > $T/work/scripts/e2e/run.js
( cd $T/work && $B/mem-slot run chk 10 -- node scripts/e2e/run.js $T/ran 2>/dev/null ) & W=$!
sleep 3; ok "배포 중엔 안 돎" "$([ -e $T/ran ] && echo yes || echo no)" no
ok "가벼운 일은 바로" "$($B/mem-slot run lite 10 -- echo hi 2>/dev/null)" hi
kill $DP; wait $DP 2>/dev/null; wait $W; ok "배포가 끝나면 돎" "$([ -e $T/ran ] && echo yes || echo no)" yes
echo "4. 죽은 잠금은 배포 중이 아님 · 배포 자신의 검사는 안 막음"
ok "죽은 잠금" "$(hook $T/pos "$HC")" 0
echo '{"key":"pos","pid":'$$',"procStart":"'$(awk '{print $22}' /proc/$$/stat)'"}' > $T/board/deploy.lock
$B/deploy-busy >/dev/null; ok "배포 안에서 부르면 아님" $? 1
rm $T/board/deploy.lock
echo "5. 배포 준비 중 — 그 솔루션만 · 준비 방 자신은 됨"
echo '{"paused":{"pos":{"gate":"deploy","gateRoom":"aaaa1111","at":"2026-12-26T18:00:00Z"}}}' > $T/board/state.json
ok "같은 솔루션" "$(hook $T/pos "$HC")" 2
ok "다른 솔루션" "$(hook $T/work "$HC")" 0
ok "준비 방" "$(CLAUDE_JOB_DIR=/x/jobs/aaaa1111 hook $T/pos "$HC")" 0
echo "6. 묶음 검증이 도는 중 — --verify 로 물을 때만"
now=$(date -u +%FT%TZ); st() { echo '{"verifySplit":{"pos":{"batch":{"qid":"v1"}}},"qStarted":{"v1":{"id":"bbbb2222","at":"'$1'"}}}' > $T/board/state.json; }
st $now; $B/deploy-busy >/dev/null; ok "보통 물음엔 아님" $? 1
ok "--verify" "$($B/deploy-busy --verify | cut -f1,3)" "$(printf 'pos\tverify')"
( cd $T/pos && $B/deploy-busy wait --verify 0 2>/dev/null ); ok "그 폴더는 기다림" $? 75
( cd $T/work && $B/deploy-busy wait --verify 0 ); ok "다른 폴더는 안 기다림" $? 0
st $(date -u -d '-7 hours' +%FT%TZ); $B/deploy-busy --verify >/dev/null; ok "6시간 넘은 검증은 안 셈" $? 1
echo '{"verifySplit":{"pos":{"batch":null}},"qStarted":{}}' > $T/board/state.json; $B/deploy-busy --verify >/dev/null; ok "검증이 끝나면 아님" $? 1
echo; echo "통과 $pass · 실패 $fail"; [ $fail = 0 ]
