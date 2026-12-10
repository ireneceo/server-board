#!/bin/bash
# dev-chrome.sh — «💻 내 컴퓨터 크롬 실행기» (맥·리눅스 · 윈도우는 dev-chrome.ps1)
#   상황판의 «내 컴퓨터 크롬 일» 중 내 일을 하나씩 받아 와서, «y» 를 누르면 이 컴퓨터의 Claude Code + 크롬 확장(로그인된 크롬)으로 한다.
#   연결(한 번 · 상황판 💻 칸 «이 컴퓨터 연결» 이 코드와 함께 이 줄을 채워 보여 줌):
#     curl -fsSL <상황판 주소>/runner/dev-chrome.sh -o ~/dev-chrome && bash ~/dev-chrome --url <상황판 주소> --pair ABCD-EFGH
#   다음부터:  bash ~/dev-chrome      한 번만: bash ~/dev-chrome --once      끝내기: Ctrl+C
#   지키는 것: 컴퓨터가 끌어감(상황판이 컴퓨터로 들어오는 길 없음) · 열쇠는 ~/.dev-chrome/<서버>/auth (600) · 열쇠를 보내기 전에 그 주소가 같은 상황판인지 확인
#             · 일마다 승인(올린 곳·순서 전문을 먼저 보임) · 크롬 도구만(명령·파일 쓰기 없음) · 빈 폴더 · 한 번에 하나 · 25분
set -u
umask 077
LIMIT="${DEV_CHROME_LIMIT:-1500}"
ROOT="$HOME/.dev-chrome"; mkdir -p "$ROOT"; chmod 700 "$ROOT"
URL=""; PAIR=""; ONCE=0
while [ $# -gt 0 ]; do
  case "$1" in
    --url) URL="${2:-}"; shift 2 ;;
    --pair) PAIR="${2:-}"; shift 2 ;;
    --once) ONCE=1; shift ;;
    *) echo "모르는 값: $1"; exit 2 ;;
  esac
done
[ -z "$URL" ] && [ -f "$ROOT/default" ] && URL="$(cat "$ROOT/default")"
case "$URL" in http://localhost:[0-9]*|http://127.0.0.1:[0-9]*|https://*) ;; *) echo "상황판 주소가 없어요 — 상황판 💻 칸 «이 컴퓨터 연결» 의 줄을 그대로 붙여 넣어 주세요"; exit 2 ;; esac
URL="${URL%/}"
DIR="$ROOT/$(printf '%s' "$URL" | sed 's#^[a-z]*://##; s#[^A-Za-z0-9.-]#_#g')"; mkdir -p "$DIR"
LOG="$DIR/dev-chrome.log"; [ -d "$HOME/Library/Logs" ] && LOG="$HOME/Library/Logs/dev-chrome.log"
log() { echo "$(date '+%F %T') $*" >> "$LOG"; }
if ! command -v claude >/dev/null 2>&1; then
  echo "이 컴퓨터에 Claude Code(claude 명령)가 없어요. 먼저 터미널에:"
  echo "  curl -fsSL https://claude.ai/install.sh | bash"
  echo "그 뒤 새 터미널에서 claude 를 한 번 열어 로그인하고 다시 bash ~/dev-chrome"
  exit 1
fi
ping_name() { curl -fsS --max-time 15 "$URL/api/ping" 2>/dev/null | sed -n 's/.*"serverName":"\([^"]*\)".*/\1/p'; }
post() {   # post <경로> <JSON 본문 파일 또는 -> — 열쇠는 머리글 파일로(명령 줄·ps 에 안 보이게)
  curl -sS --max-time 30 -X POST -H 'Content-Type: application/json' ${AUTH:+-H @"$AUTH"} --data-binary @"$2" "$URL$1"
}
AUTH=""
if [ -n "$PAIR" ]; then
  name="$(ping_name)"; [ -z "$name" ] && { echo "상황판($URL)에 닿지 않아요 — 상황판 접속 통로가 켜져 있는지 보세요"; exit 1; }
  host="$(hostname 2>/dev/null | cut -c1-30)"
  printf '{"code":"%s","name":"%s"}' "$(printf '%s' "$PAIR" | tr -cd 'A-Za-z0-9-')" "$(printf '%s' "$host" | tr -cd 'A-Za-z0-9 ._-')" > "$DIR/pair.json"
  out="$(post /api/runner/pair "$DIR/pair.json")"; rm -f "$DIR/pair.json"
  key="$(printf '%s\n' "$out" | sed -n 's/^KEY //p')"
  [ -z "$key" ] && { echo "연결 못 함: $out"; exit 1; }
  printf 'Authorization: Bearer %s\n' "$key" > "$DIR/auth"; chmod 600 "$DIR/auth"
  printf '%s\n' "$name" > "$DIR/server"; printf '%s\n' "$URL" > "$ROOT/default"
  echo "✅ 이 컴퓨터를 상황판 «$name» 에 연결했어요 ($(printf '%s\n' "$out" | sed -n 's/^WHO //p'))"
  log "paired $URL"
fi
[ -f "$DIR/auth" ] || { echo "이 컴퓨터가 아직 연결 안 됐어요 — 상황판 💻 칸 «이 컴퓨터 연결» 의 줄을 붙여 넣어 주세요"; exit 2; }
AUTH="$DIR/auth"; WANT="$(cat "$DIR/server" 2>/dev/null)"
echo '{}' > "$DIR/empty.json"
echo "💻 내 컴퓨터 크롬 실행기 — 상황판 «$WANT» 의 내 일을 기다려요 (크롬은 켜 두세요 · Ctrl+C 로 끝)"
log "runner start $URL"
while :; do
  now="$(ping_name)"
  if [ "$now" != "$WANT" ]; then echo "상황판 «$WANT» 에 닿지 않아요(지금 답: ${now:-없음}) — 통로가 꺼졌는지 보세요 · 1분 뒤 다시"; [ $ONCE = 1 ] && exit 1; sleep 60; continue; fi
  out="$(post /api/runner/next "$DIR/empty.json")"
  case "$out" in
    OFF*)  [ $ONCE = 1 ] && { echo "상황판에서 내 컴퓨터 크롬이 꺼져 있어요"; exit 0; }; sleep 120; continue ;;
    NONE*) [ $ONCE = 1 ] && { echo "기다리는 내 일이 없어요"; exit 0; }; sleep 60; continue ;;
    GONE*) echo "이 컴퓨터 연결이 끊겼어요(상황판에서 끊음·만료) — 다시 연결하려면 상황판 💻 칸 «이 컴퓨터 연결»"; rm -f "$DIR/auth"; exit 2 ;;
    JOB*)  ;;
    *)     echo "상황판 답: $(printf '%s' "$out" | head -c 200) — 1분 뒤 다시"; [ $ONCE = 1 ] && exit 1; sleep 60; continue ;;
  esac
  mid="$(printf '%s\n' "$out" | sed -n '1s/^JOB //p' | tr -cd 'a-z0-9')"
  title="$(printf '%s\n' "$out" | sed -n 's/^TITLE //p' | head -1)"
  sites="$(printf '%s\n' "$out" | sed -n 's/^SITES //p' | head -1)"
  from="$(printf '%s\n' "$out" | sed -n 's/^FROM //p' | head -1)"
  plan="$(printf '%s\n' "$out" | sed -n '1,/^---$/s/^PLAN /     /p')"
  prompt="$(printf '%s\n' "$out" | sed '1,/^---$/d')"
  echo; echo "━━ 새 일: $title"; echo "   올린 곳: ${from:--}"; echo "   열 사이트: $sites"; echo "   할 순서:"; printf '%s\n' "$plan"
  printf "   이 컴퓨터의 크롬으로 지금 할까요? [y 실행 / n 미룸] "
  yn=""; read -r yn </dev/tty 2>/dev/null || yn=""
  job="$DIR/$mid"; mkdir -p "$job"
  finish() {   # finish <state> <결과 파일>
    printf '{"mid":"%s","state":"%s","b64":"%s"}' "$mid" "$1" "$(head -c 12000 "$2" | base64 | tr -d '\n')" > "$job/done.json"
    post /api/runner/done "$job/done.json" >/dev/null; rm -f "$job/done.json"
  }
  if [ "$yn" != "y" ] && [ "$yn" != "Y" ]; then
    echo "⏸ 내 컴퓨터에서 미룸" > "$job/send.txt"; finish held "$job/send.txt"; log "held $mid"
    echo "   미뤘어요(상황판 카드에서 «다시 보내기» 로 다시 받을 수 있어요)"; [ $ONCE = 1 ] && exit 0; continue
  fi
  cd "$job" || exit 1
  log "start $mid"; echo "   하는 중… (최대 $((LIMIT/60))분 · 크롬 확장이 사이트 허락을 물으면 크롬에서 눌러 주세요)"
  printf '%s' "$prompt" | claude --chrome -p --allowedTools "mcp__claude-in-chrome" --disallowedTools "Bash,Write,Edit,NotebookEdit,WebFetch" > "$job/result.txt" 2> "$job/err.txt" &
  pid=$!
  ( sleep "$LIMIT"; kill "$pid" 2>/dev/null ) & wd=$!
  wait "$pid"; rc=$?
  kill "$wd" 2>/dev/null; wait "$wd" 2>/dev/null
  first="$(grep -m1 -v '^[[:space:]]*$' "$job/result.txt" 2>/dev/null)"
  if [ $rc -ne 0 ] || [ ! -s "$job/result.txt" ]; then
    state=fail; { echo "❌ 내 컴퓨터에서 실행 실패(끝 코드 $rc)"; tail -c 1500 "$job/err.txt"; } > "$job/send.txt"
  else
    case "$first" in *⏸*) state=held ;; *❌*) state=fail ;; *) state=done ;; esac
    cp "$job/result.txt" "$job/send.txt"
  fi
  finish "$state" "$job/send.txt"
  log "end $mid $state rc=$rc"
  echo "   끝: $state — $(head -n 1 "$job/send.txt" | head -c 200)"
  cd "$ROOT" || exit 1
  [ $ONCE = 1 ] && exit 0
done
