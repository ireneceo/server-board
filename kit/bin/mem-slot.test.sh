#!/usr/bin/env bash
# mem-slot 자동 시험 — bash bin/mem-slot.test.sh  (실제 자리표 ~/.mem-slot 은 건드리지 않음)
set -u
M=$(cd "$(dirname "$0")" && pwd)/mem-slot
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
export MEM_SLOT_DIR=$T MEM_SLOT_STEP=1 MEM_SLOT_SWAP_FREE_MIN=0 MEM_SLOT_PSI_FILE=/dev/null MEM_SLOT_BOX_SWAP=0
TOTAL=$(awk '/MemTotal/{print int($2/1024)}' /proc/meminfo)
export MEM_SLOT_RESERVE=$((TOTAL - 1000))   # 나눠 쓸 메모리 1000MB
pass=0; fail=0
ok() { if [ "$2" = "$3" ]; then pass=$((pass+1)); echo "  ✓ $1"; else fail=$((fail+1)); echo "  ✗ $1 — 기대 [$3] 실제 [$2]"; fi; }
t0() { date +%s; }

echo "1. 순서·나눠 쓰기 (몫 300 → 상자 390: 둘은 함께, 셋째는 줄)"
s=$(t0); O=$T/o1
( $M run A 300 -- bash -c "echo A \$((\$(date +%s)-$s)) >> $O; sleep 3" 2>/dev/null ) & sleep .4
( $M run B 300 -- bash -c "echo B \$((\$(date +%s)-$s)) >> $O; sleep 3" 2>/dev/null ) & sleep .4
( $M run C 300 -- bash -c "echo C \$((\$(date +%s)-$s)) >> $O" 2>/dev/null ) & sleep .4
( $M run D 10 -- bash -c "echo D \$((\$(date +%s)-$s)) >> $O" 2>/dev/null ) &
wait
ok "A·B 같이 시작" "$(awk '$1=="B"{print ($2<=1)}' $O)" 1
ok "C 는 A 끝난 뒤" "$(awk '$1=="C"{print ($2>=3)}' $O)" 1
ok "D(작아도) C 를 새치기 안 함" "$(awk '$1=="C"{c=NR} $1=="D"{d=NR} END{print (d>c)}' $O)" 1

echo "2. 시간 초과 → 75, 실행 안 함"
( $M run H 900 -- sleep 4 2>/dev/null ) & sleep .5
$M run I 900 --wait 2 -- touch $T/never 2>/dev/null; ok "종료 75" $? 75
ok "명령 실행 안 됨" "$([ -e $T/never ] && echo yes || echo no)" no
wait

echo "3. 상자 한도 넘으면 그 작업만 죽음"
$M run boxtest 100 -- python3 -c "x=bytearray(400*1024*1024)" 2>/dev/null; ok "종료 137" $? 137

echo "4. 종료 코드·환경·폴더·입력 그대로"
$M run ec 10 -- bash -c 'exit 7' 2>/dev/null; ok "종료 7" $? 7
ok "환경 변수" "$(FOO=bar $M run env 10 -- bash -c 'echo $FOO' 2>/dev/null)" bar
ok "폴더" "$(cd /tmp && $M run cwd 10 -- pwd 2>/dev/null)" /tmp
ok "입력" "$(echo hi | $M run in 10 -- cat 2>/dev/null)" hi

echo "5. 감싼 프로그램만 죽어도 상자 안 작업이 살아 있으면 자리 유지"
$M run held 700 -- sleep 5 2>/dev/null & W=$!; sleep 1
kill -9 $W 2>/dev/null; sleep .5
ok "자리 남음" "$($M status | grep -c 'held')" 1
$M run next 700 --wait 1 -- true 2>/dev/null; ok "다음 큰 작업은 기다림(75)" $? 75
sleep 5
ok "작업 끝나면 자리 빔" "$($M status | grep -c 'held')" 0

echo "6. 스왑이 거의 다 찼거나 멈칫거리면 기다림 · 스왑을 많이 «쓰고만» 있으면 통과"
MEM_SLOT_SWAP_FREE_MIN=99999999 $M run sw 10 --wait 1 -- true 2>/dev/null; ok "남은 스왑 부족 → 75" $? 75
printf 'some avg10=60.00 avg60=1 avg300=0 total=1\nfull avg10=35.50 avg60=1 avg300=0 total=1\n' > $T/psi
MEM_SLOT_PSI_FILE=$T/psi $M run ps 10 --wait 1 -- true 2>/dev/null; ok "멈칫거림 35% → 75" $? 75
printf 'some avg10=3.00 avg60=1 avg300=0 total=1\nfull avg10=0.40 avg60=0 avg300=0 total=1\n' > $T/psi
MEM_SLOT_PSI_FILE=$T/psi $M run ps2 10 --wait 1 -- true 2>/dev/null; ok "멈칫거림 0.4% → 실행" $? 0
MEM_SLOT_SWAP_FREE_MIN=1024 MEM_SLOT_PSI_FILE=/proc/pressure/memory $M run real 10 --wait 1 -- true 2>/dev/null; ok "지금 서버(스왑 ~2GB 사용·여유 6GB) → 실행" $? 0

echo "7. 순번 파일이 지워져도 새치기 없음"
( $M run L1 900 -- sleep 3 2>/dev/null ) & sleep .4
( $M run L2 900 -- bash -c "echo L2 >> $T/o7" 2>/dev/null ) & sleep .4
rm -f $T/.seq
( $M run L3 10 -- bash -c "echo L3 >> $T/o7" 2>/dev/null ) &
wait
ok "L2 가 L3 보다 먼저" "$(tr '\n' ' ' < $T/o7)" "L2 L3 "

echo "8. 잘못된 입력 → 2"
$M run x 10 --wait abc -- true 2>/dev/null; ok "--wait 숫자 아님" $? 2
$M run x abc -- true 2>/dev/null; ok "MB 숫자 아님" $? 2

echo "9. 몫이 나눠 쓸 메모리보다 크면 상자를 그 크기로 (혼자 들어감)"
$M run big 99999 --wait 1 -- true 2>/dev/null; rc=$?
ok "들어가거나(0) 남은 메모리 부족으로 기다림(75)" "$([ $rc = 0 ] || [ $rc = 75 ] && echo y)" y
ok "상자 기록이 나눠 쓸 메모리 이하" "$(grep -c 'start big need=1000 box=1000' $T/events.log 2>/dev/null || echo 0)" "$([ $rc = 0 ] && echo 1 || echo 0)"

ok "작업은 earlyoom 이 먼저 고르는 점수(oom_score_adj 500)로 돈다" "$(MEM_SLOT_NOBOX=1 MEM_SLOT_DIR=$T/adj bash "$(dirname "$0")/mem-slot" run adj 10 -- cat /proc/self/oom_score_adj 2>/dev/null)" 500

echo "10. 양보(--low) — 늦어도 되는 일은 줄에서 보통 작업 뒤 · 자리 안에서 yield-wanted 로 «나 때문에 기다림» 을 앎"
O=$T/o10
( $M run hold 900 -- sleep 3 2>/dev/null ) & sleep .4
( $M run patrolA 900 --low -- bash -c "echo LOW >> $O" 2>/dev/null ) & sleep .4
( MEM_SLOT_LOW= $M run build 900 -- bash -c "echo HI >> $O" 2>/dev/null ) &
wait
ok "늦게 선 보통 작업(build)이 먼저 선 낮은 일(patrol)보다 먼저" "$(tr '\n' ' ' < $O)" "HI LOW "
ok "낮은 일 기록에 low=1" "$(grep -c 'start patrolA .* low=1' $T/events.log)" 1
O=$T/o10b
( $M run patrolB 900 --low -- bash -c "for i in 1 2 3 4 5 6; do w=\$($M yield-wanted) && { echo \"YIELD \$w\" >> $O; exit 0; }; sleep 1; done; echo NOYIELD >> $O" 2>/dev/null ) & sleep 1.5
( $M run build2 900 -- true 2>/dev/null ) &
wait
ok "자리 잡은 낮은 일이 기다리는 build2 를 봄" "$(cat $O)" "YIELD build2"
O=$T/o10c
MEM_SLOT_LOW=1 $M run patrolC 10 -- bash -c "$M yield-wanted; echo rc=\$? >> $O" 2>/dev/null
ok "기다리는 작업 없으면 1" "$(cat $O)" "rc=1"
$M run normal 10 -- bash -c "$M yield-wanted; echo rc=\$? >> $T/o10d" 2>/dev/null
ok "보통 작업이 물으면 늘 1" "$(cat $T/o10d)" "rc=1"
ok "status --json 에 low 칸" "$( ( $M run js 10 --low -- sleep 2 2>/dev/null & ) ; sleep .5; $M status --json | grep -c '\"low\":true')" 1
sleep 2

echo "10. 서버 목록(mem-slot-low.list) — 조상 명령 줄이 맞으면 --low 없이도 낮은 일"
printf '# 주석\n\nfake-nightly-xyz\\.sh\n' > $T/low.list
mkdir -p $T/bin; printf '#!/usr/bin/env bash\n"$@"\n' > $T/bin/fake-nightly-xyz.sh; chmod +x $T/bin/fake-nightly-xyz.sh
ok "목록에 맞음 → low" "$( ( MEM_SLOT_LOW_LIST=$T/low.list $T/bin/fake-nightly-xyz.sh bash -c "$M run lst 10 -- sleep 2" 2>/dev/null & ) ; sleep .6; $M status --json | grep -c '\"name\":\"lst\"[^}]*\"low\":true')" 1
ok "목록에 안 맞음 → 보통" "$( ( MEM_SLOT_LOW_LIST=$T/low.list $M run lst2 10 -- sleep 2 2>/dev/null & ) ; sleep .6; $M status --json | grep -c '\"name\":\"lst2\"[^}]*\"low\":false')" 1
ok "목록 파일 없음 → 보통" "$( ( MEM_SLOT_LOW_LIST=$T/none $T/bin/fake-nightly-xyz.sh bash -c "$M run lst3 10 -- sleep 2" 2>/dev/null & ) ; sleep .6; $M status --json | grep -c '\"name\":\"lst3\"[^}]*\"low\":false')" 1
sleep 2.5

echo "11. 비켜 주기 — 낮은 일이 쥔 자리 때문에 작업방 일이 오래 줄 서면 낮은 일을 멈추고 들인 뒤 다시 돌림"
O=$T/o11; s=$(t0)
( MEM_SLOT_PREEMPT_AFTER=2 $M run LOWJ 500 --low -- bash -c "echo L \$((\$(date +%s)-$s)) >> $O; sleep 8" 2>/dev/null; echo "Lrc $?" >> $O ) & sleep .5
( MEM_SLOT_PREEMPT_AFTER=2 $M run HIJ 500 -- bash -c "echo H \$((\$(date +%s)-$s)) >> $O; sleep 1" 2>/dev/null ) &
wait
ok "낮은 일 두 번 시작(멈춘 뒤 다시)" "$(grep -c '^L ' $O)" 2
ok "작업방 일은 낮은 일이 끝나기 전에(8초 전) 들어감" "$(awk '$1=="H"{print ($2<8)}' $O)" 1
ok "다시 돈 낮은 일은 작업방 일 뒤" "$(awk '$1=="H"{h=NR} $1=="L"{l=NR} END{print (l>h)}' $O)" 1
ok "낮은 일 최종 종료 0" "$(awk '$1=="Lrc"{print $2}' $O)" 0
ok "events.log 에 preempt" "$(grep -c 'preempt LOWJ' $T/events.log)" 1

echo "12. 비켜 주기 한도(MEM_SLOT_PREEMPT_MAX=0) → 끝까지 둠"
O=$T/o12; s=$(t0)
( MEM_SLOT_PREEMPT_AFTER=1 MEM_SLOT_PREEMPT_MAX=0 $M run LOW2 500 --low -- bash -c "echo L \$((\$(date +%s)-$s)) >> $O; sleep 4" 2>/dev/null ) & sleep .5
( $M run HI2 500 -- bash -c "echo H \$((\$(date +%s)-$s)) >> $O" 2>/dev/null ) &
wait
ok "낮은 일 한 번만" "$(grep -c '^L ' $O)" 1
ok "작업방 일은 낮은 일 끝난 뒤" "$(awk '$1=="H"{print ($2>=4)}' $O)" 1

echo "12-2. 횟수를 다 써도 배포가 뜨면 비킨다 — 배포가 끝난 뒤 처음부터"
O=$T/o122; printf '#!/bin/bash\n[ "$1" = match ] && { cat >/dev/null; exit 0; }\n[ -e %s ] && printf "k\\tDEP\\trun\\n"\n' "$T/dep.on" > $T/busy; chmod +x $T/busy
( MEM_SLOT_DEPLOY_BUSY=$T/busy MEM_SLOT_PREEMPT_MAX=0 $M run LOW3 100 --low -- bash -c "echo L >> $O; sleep 5; echo E >> $O" 2>/dev/null ) & sleep 2.5
touch $T/dep.on; sleep 3; rm $T/dep.on; wait
ok "배포에 비킨 뒤 다시 돎(시작 2 · 끝 1)" "$(grep -c L $O)/$(grep -c E $O)" "2/1"

echo "13. 중요 방(⭐) 일은 줄에서 보통 작업방 일보다 앞"
O=$T/o13; echo r-top > $T/hi.rooms
( $M run BIG 500 -- bash -c "sleep 3" 2>/dev/null ) & sleep .5
( MEM_SLOT_HI_ROOMS=$T/hi.rooms CLAUDE_JOB_DIR=/x/r-norm $M run NORM 500 -- bash -c "echo N >> $O; sleep 1" 2>/dev/null ) & sleep .5
( MEM_SLOT_HI_ROOMS=$T/hi.rooms CLAUDE_JOB_DIR=/x/r-top $M run TOP 500 -- bash -c "echo T >> $O; sleep 1" 2>/dev/null ) & sleep .5
ok "status 에 high 칸" "$($M status --json | grep -c '"name":"TOP"[^}]*"high":true')" 1
wait
ok "늦게 선 중요 방 일이 먼저" "$(tr '\n' ' ' < $O)" "T N "

ok "자리표 비어 있음" "$(ls $T | grep -cE '^[0-9]+\.[0-9]+$')" 0
echo "통과 $pass · 실패 $fail"
[ $fail = 0 ]
