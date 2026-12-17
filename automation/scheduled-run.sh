#!/bin/zsh
# macOS launchd entrypoint for the hourly newsroom run (replaces the Codex task).
# The mechanical part runs without a model: start, session check and brief.
# Claude Code is invoked headless only when there is real editorial work.
set -u
ROOT=${0:A:h:h}
cd "$ROOT" || exit 1
export PATH="/opt/homebrew/bin:$HOME/.local/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
umask 077
if [[ -z ${ARENA_NEWSROOM_SUPERVISED:-} && -z ${ARENA_NEWSROOM_MANUAL_REASON:-} ]]; then
  exec python3 -B automation/newsroom_supervisor.py
fi
LOGDIR="$ROOT/.editorial/scheduled"; mkdir -p "$LOGDIR"
LOG="$LOGDIR/$(date +%F).log"
log() { print -r -- "$(date '+%F %T') $*" >> "$LOG"; }
notify() { [[ -n ${ARENA_NEWSROOM_NO_NOTIFY:-} ]] || osascript -e "display notification \"$1\" with title \"ArenaTurka haber otomasyonu\"" >/dev/null 2>&1; }
PY=$(command -v python3)
CLAUDE=${ARENA_NEWSROOM_CLAUDE:-$(command -v claude)}
DRY=${ARENA_NEWSROOM_DRY_RUN:-}
json() { "$PY" -I -c "import json,sys; d=json.load(sys.stdin); print(eval(sys.argv[1], {}, {'d': d}))" "$1"; }

# Lightweight defaults: few stories per run and a cheaper model. Override per machine.
LIMITS=(--max-new "${ARENA_NEWSROOM_MAX_NEW:-5}" --max-backlog "${ARENA_NEWSROOM_MAX_BACKLOG:-2}")
MODEL=${ARENA_NEWSROOM_MODEL:-sonnet}
if [[ -n ${ARENA_NEWSROOM_MANUAL_REASON:-} ]]; then
  # Only for an explicit user-requested run outside the schedule (e.g. a test).
  start=$("$PY" automation/newsroom.py manual-start --manual-reason "$ARENA_NEWSROOM_MANUAL_REASON" "${LIMITS[@]}" 2>&1)
else
  start=$("$PY" automation/newsroom.py scheduled-start "${LIMITS[@]}" 2>&1)
fi
st=$(print -r -- "$start" | json "d.get('status') or d.get('error')" 2>/dev/null || print parse_error)
if [[ $st != started ]]; then
  # outside_schedule / completed stay silent; busy and errors are logged.
  [[ $st == outside_schedule || $st == completed ]] || { log "start: $st"; [[ $st == busy ]] || notify "Başlatılamadı: $st"; }
  exit 10
fi
TOKEN=$(print -r -- "$start" | json "d['token']")
SLOT=$(print -r -- "$start" | json "d['slot']")
finish() { "$PY" automation/newsroom.py "$@" --token "$TOKEN" >> "$LOG" 2>&1; }
log "started $SLOT"
notify "Başladı: $SLOT"

brief=$("$PY" automation/newsroom.py brief --token "$TOKEN" 2>&1)
if ! print -r -- "$brief" | json "d.get('ok') is not False" | grep -q True; then
  log "brief failed: $(print -r -- "$brief" | tail -c 400)"
  finish fail --reason "brief failed in scheduled runner"; notify "Brief başarısız; ayrıntı .editorial/scheduled günlüğünde."; exit 0
fi
idle=$(print -r -- "$brief" | json "d['idle']")
session=$(print -r -- "$brief" | json "d.get('cms_session',{}).get('status')")
BRIEF_FILE="$ROOT/.editorial/runs/$SLOT/brief.json"
if [[ $idle == True ]]; then log "idle"; finish complete; notify "Bitti: yeni içerik üretilmedi (iş yok)."; exit 0; fi
if [[ $session != ok ]]; then
  # The headless runner has no browser fallback; never research without a usable session.
  log "cms_session=$session"
  finish fail --reason "CMS bağlantısı veya yetkisi: $session"
  notify "CMS bağlantısı veya yetkisi $session (newsroom.py session)."; exit 0
fi
if [[ -n $DRY ]]; then log "dry run: would invoke model"; finish complete; exit 0; fi
if [[ -z $CLAUDE ]]; then log "claude CLI not found"; finish fail --reason "claude CLI bulunamadı"; notify "claude CLI bulunamadı."; exit 0; fi

PROMPT="$(cat automation/PROMPT-headless.txt)

TOKEN=$TOKEN
Yeni haber başlatma sınırı model başlangıcından 25 dakika, toplam süre 30 dakika. 19.00 itibarıyla yeni işlem başlatma.
SLOT=$SLOT
BRIEF=$BRIEF_FILE"
EDITORIAL="//$ROOT/.editorial/**"
MCP=$(mktemp); trap 'rm -f "$MCP"' EXIT; print '{"mcpServers":{}}' > "$MCP"
model_args=(--model "$MODEL")
finish model-start
log "invoking primary $MODEL with ChatGPT Codex quota fallback"
# The supervisor holds caffeinate across preparation and model execution.
ARENA_NEWSROOM_MANAGED=1 "$PY" -B automation/newsroom_model.py "$LOGDIR/$SLOT.model.json" "$TOKEN" "$CLAUDE" -p "$PROMPT" "${model_args[@]}" \
  --strict-mcp-config --mcp-config "$MCP" --no-session-persistence --output-format json \
  --allowedTools "Read" "Glob" "Grep" "Write($EDITORIAL)" "Edit($EDITORIAL)" "Bash(python3 automation/newsroom.py *)" \
  --disallowedTools "Agent" "Task" "WebFetch" "WebSearch" "Bash(git *)" "Bash(ssh *)" \
  2>> "$LOG"
code=$?
rm -f "$MCP"
log "model exited $code"

# If the model did not close the run, close it with the reason; drafts already saved stay.
still=$("$PY" -I -c "
import json,sys; s=json.load(open(sys.argv[1])); l=s.get('lease') or {}
print(l.get('slot')==sys.argv[2] and s['cycles'].get(sys.argv[2],{}).get('status')=='running')" "$ROOT/.editorial/state.json" "$SLOT")
if [[ $still == True ]]; then
  cause=$("$PY" -B -c "import json,sys; c=json.load(open(sys.argv[1]))['cycles'][sys.argv[2]]; r=c.get('model_result',{}); print(r.get('provider','claude')+'_quota' if r.get('quota_retry_at') else r.get('reason') or 'model_exit_'+str(r.get('exit_code')))" "$ROOT/.editorial/state.json" "$SLOT")
  request=$("$PY" -I -c "import json,sys; c=json.load(open(sys.argv[1]))['cycles'][sys.argv[2]]; print(c.get('completion_requested',{}).get('action',''))" "$ROOT/.editorial/state.json" "$SLOT")
  if [[ $code == 0 && $request == complete ]]; then
    finish complete || finish fail --reason "completion blocked by unresolved CMS writes"
  else
    finish fail --reason "$cause"
  fi
fi
result=$("$PY" -B automation/newsroom.py notification --slot "$SLOT")
log "closed: $result"
notify "$result"
exit 0
