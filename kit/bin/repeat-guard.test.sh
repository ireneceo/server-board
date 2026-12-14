#!/usr/bin/env bash
# repeat-guard 시험 — 같은 문제 되풀이(2번째·4번째)에만 «원인판정» 안내가 붙는가
set -u
G="$(cd "$(dirname "$0")" && pwd)/repeat-guard"
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
pass=0; fail=0
# transcript 만들기: 인자 = 앞선 사용자 말들
mk() { python3 -I - "$T/t.jsonl" "$@" <<'EOF'
import json, sys
with open(sys.argv[1], 'w') as f:
    for x in sys.argv[2:]:
        if x == '@FABLE':
            f.write(json.dumps({'type': 'assistant', 'message': {'content': [{'type': 'tool_use', 'name': 'Agent', 'input': {'model': 'fable', 'prompt': 'x'}}]}}) + '\n')
        else:
            f.write(json.dumps({'type': 'user', 'message': {'role': 'user', 'content': x}}) + '\n')
EOF
}
run() { python3 -I -c 'import json,sys; print(json.dumps({"prompt":sys.argv[1],"transcript_path":sys.argv[2]}))' "$1" "$T/t.jsonl" | python3 -I "$G"; }
expect() {  # expect <이름> <fire|quiet> <지금 말> [앞선 말…]
  local name="$1" want="$2" now="$3"; shift 3
  mk "$@"; local out; out="$(run "$now")"
  if { [ "$want" = fire ] && [[ "$out" == *원인판정* || "$out" == *root-cause* ]]; } || { [ "$want" = quiet ] && [ -z "$out" ]; }; then pass=$((pass+1)); else fail=$((fail+1)); echo "✗ $name — 기대 $want · 받음: ${out:0:160}"; fi
}
TASK=$'[상황판에서 __OWNER__ 가 맡긴 일]\n- 규칙 줄 안 됐으면 빠진 것을 새 ⏸ 로\n\n[할 일]\n'
REPLY=$'[상황판에서 __OWNER__ 가 보낸 답]\n'

# 실제 사례(방 962bfe55): 첫 «안 보이고 바뀌지도 않아» → 두 번째 «안 됐어요 — 여전히» 에서 붙음
expect '962bfe55 두 번째' fire "${REPLY}올린 질문(계정 추가 한 번 더)에 대한 __OWNER__ 답: 안 됐어요 — 여전히 반응이 없잖아." "${TASK}계정바꾸기 제대로 작동 안해" "${REPLY}등록도 된거 안보이고 바뀌지도 않아"
expect '첫 번째 불만은 조용' quiet "${REPLY}등록도 된거 안보이고 바뀌지도 않아" "${TASK}계정 바꾸기 만들어 줘"
# 첫 일 글은 강한 신호만 — «작동 안해»(약함)는 안 셈
expect '첫 일 약한 신호 안 셈' quiet "${REPLY}여전히 안 보여" "${TASK}계정바꾸기 제대로 작동 안해"
# 첫 일 글의 강한 신호(«계속 안되네»)는 셈 → 이어서 한 번 더면 2번째
expect '첫 일 강한 신호 셈' fire "${REPLY}안 됐어요" "${TASK}배포가 계속 안되네 고쳐"
# 금지 말(«하면 안 돼»)은 신호 아님
expect '금지 말' quiet "${REPLY}그렇게 지우면 안 돼. 다른 화면은 건드리면 안 되고" "${REPLY}안 보여"
# 상황판이 만든 말은 안 셈
expect '상황판 말 안 셈' quiet "${REPLY}안 됐어요" "${TASK}[상황판 — 🤖 AI 테스트 묶음] 여전히 안 보이는 항목" "[상황판 다음 차례] 아직 안 됐으면 기다림" "${REPLY}[상황판 — __OWNER__ 가 맡긴 일을 했어요] 여전히"
expect '이어 붙인 요약 안 셈' quiet "${REPLY}안 됐어요" "This session is being continued from a previous conversation. 여전히 안 됨" "Stop hook feedback: 🚦 아직 안 됨"
expect '남긴 말 셈' fire $'[상황판 — 일하는 중인 이 방에 __OWNER__ 가 보낸 말 (…)]\n먼저 읽고 안 됐으면…\n\n__OWNER__ 의 말: 또 안 나와' "${REPLY}안 보여"
# 3번째는 조용(2·4번째만), 4번째는 Fable 호출이 없을 때만
expect '세 번째 조용' quiet "${REPLY}또 안 돼요" "${REPLY}안 보여" "${REPLY}여전히 안 돼"
expect '네 번째 Fable 없음' fire "${REPLY}또 안 돼요" "${REPLY}안 보여" "${REPLY}여전히 안 돼" "${REPLY}그대로야"
expect '네 번째 Fable 있음' quiet "${REPLY}또 안 돼요" "${REPLY}안 보여" "@FABLE" "${REPLY}여전히 안 돼" "${REPLY}그대로야"
# 터미널 직접 대화: 첫 말은 맡긴 일
expect '터미널 두 번째' fire "아직도 안 열려" "로그인 화면이 안 열려" "고쳤다며? 똑같이 안 돼"
expect '터미널 신호 없는 말' quiet "이번엔 버튼 색 바꿔 줘" "안 열려" "여전히 안 열려"
# 영어
expect 'English' fire "${REPLY}Still not working." "${REPLY}The button does not respond — nothing happens"
expect 'English try again 조용' quiet "${REPLY}Please try again with the new file" "${REPLY}nothing happens"
# 고장 입력에도 조용(작업방을 세우지 않음)
out="$(echo 'not json' | python3 -I "$G")"; rc=$?
if [ -z "$out" ] && [ $rc -eq 0 ]; then pass=$((pass+1)); else fail=$((fail+1)); echo "✗ 고장 입력 — rc=$rc out=$out"; fi
echo "repeat-guard: $pass 통과 · $fail 실패"
[ $fail -eq 0 ]
