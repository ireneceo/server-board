# ── 상황판 — 서버 창 명령 감지 (2026-12-15) ──
# 서버 창(SSH 터미널)에서 친 명령마다 «시각 · 종료 코드 · 지문» 한 줄을 ~/.local/state/dev-board/cmd.log 에 적는다.
# (EN) Board — server-window command detection: logs only «time · exit code · 16-char hash of the first 40 chars» per command to ~/.local/state/dev-board/cmd.log, never the command text. Off: touch ~/.dev-cmdlog-off
# 지문 = 명령 앞 40자(빈칸 뺌)의 해시 16자리 — 명령 글 자체는 남기지 않는다(비밀번호·열쇠가 새지 않게).
# 상황판이 «서버 창에서 하기» 카드의 명령과 지문을 맞춰, 친 즉시 «했어요» 를 대신 보내고 카드를 뺀다.
# 끄기: touch ~/.dev-cmdlog-off
if [[ $- == *i* ]] && [ -z "${CLAUDECODE:-}" ] && [ -z "${__DEV_CMDLOG:-}" ]; then
  __DEV_CMDLOG=1
  __dev_cmdlog() {
    local e=$? h n s f="$HOME/.local/state/dev-board/cmd.log"
    h=$(HISTTIMEFORMAT= builtin history 1 2>/dev/null)
    h=${h#"${h%%[![:space:]]*}"}; n=${h%%[[:space:]]*}
    # 첫 프롬프트(아직 친 명령 없음 · 지난 접속의 마지막 줄) · 같은 번호(빈 Enter · 기록 안 된 명령)는 건너뜀
    if [ -z "${__dev_cmdlog_n+x}" ] || [ "$n" = "$__dev_cmdlog_n" ]; then __dev_cmdlog_n=$n; return $e; fi
    __dev_cmdlog_n=$n
    [ -f "$HOME/.dev-cmdlog-off" ] && return $e
    s=${h#"$n"}; s=${s//[[:space:]]/}; s=${s#!}; s=${s:0:40}
    [ ${#s} -ge 8 ] || return $e
    mkdir -p "${f%/*}" 2>/dev/null && chmod 700 "${f%/*}" 2>/dev/null
    printf '%s\t%s\t%s\n' "$(date +%s)" "$e" "$(printf '%s' "$s" | sha256sum | cut -c1-16)" >> "$f" 2>/dev/null
    chmod 600 "$f" 2>/dev/null
    # 길어지면 끝 500줄만
    if [ "$(stat -c %s "$f" 2>/dev/null || echo 0)" -gt 65536 ]; then tail -n 500 "$f" > "$f.tmp" 2>/dev/null && mv "$f.tmp" "$f"; fi
    return $e
  }
  PROMPT_COMMAND="__dev_cmdlog${PROMPT_COMMAND:+;$PROMPT_COMMAND}"
fi
