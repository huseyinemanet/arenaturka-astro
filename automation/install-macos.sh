#!/bin/zsh
# Install, remove or inspect the macOS launchd agent for the hourly newsroom run.
#   automation/install-macos.sh install | uninstall | status | run-now
# The agent fires at 08:00 and 10:00-18:00 (09:00 is skipped) local time. launchd runs a missed slot once after
# the Mac wakes; a closed lid or powered-off Mac still means no run.
set -eu
ROOT=${0:A:h:h}
LABEL=com.arenaturka.newsroom
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
DOMAIN="gui/$(id -u)"
case ${1:-status} in
  install)
    chmod 700 "$ROOT/automation/scheduled-run.sh"
    mkdir -p "$ROOT/.editorial/scheduled" "$HOME/Library/LaunchAgents"
    hours=""
    # 08:00, then hourly 10:00-18:00; idle hours never call the model anyway.
    for h in ${=ARENA_NEWSROOM_HOURS:-8 10 11 12 13 14 15 16 17 18}; do
      [[ $h == 8 || ( $h -ge 10 && $h -le 18 ) ]] || { print "Hour $h is outside the 08:00 / 10-18 schedule"; exit 2; }
      hours+="<dict><key>Hour</key><integer>$h</integer><key>Minute</key><integer>0</integer></dict>"
    done
    cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>$LABEL</string>
<key>ProgramArguments</key><array><string>/bin/zsh</string><string>$ROOT/automation/scheduled-run.sh</string></array>
<key>WorkingDirectory</key><string>$ROOT</string>
<key>StartCalendarInterval</key><array>$hours</array>
<key>StartInterval</key><integer>300</integer>
<key>RunAtLoad</key><true/>
<key>ProcessType</key><string>Background</string>
<key>StandardOutPath</key><string>$ROOT/.editorial/scheduled/launchd.log</string>
<key>StandardErrorPath</key><string>$ROOT/.editorial/scheduled/launchd.log</string>
</dict></plist>
EOF
    plutil -lint "$PLIST" >/dev/null
    launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
    launchctl bootstrap "$DOMAIN" "$PLIST"
    print "Installed $LABEL at ${ARENA_NEWSROOM_HOURS:-8 10 11 12 13 14 15 16 17 18}:00. Disable the Codex task to avoid duplicate attempts."
    ;;
  uninstall)
    launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
    rm -f "$PLIST"; print "Removed $LABEL." ;;
  status)
    launchctl print "$DOMAIN/$LABEL" 2>/dev/null | grep -E "state =|last exit code|runs =" || print "$LABEL is not loaded."
    ls -1t "$ROOT/.editorial/scheduled/"*.log 2>/dev/null | head -1 | xargs -I{} tail -n 5 {} ;;
  run-now)
    launchctl kickstart "$DOMAIN/$LABEL" && print "Triggered; the runner exits immediately outside the 08:00 / 10:00-18:00 schedule." ;;
  *) print "usage: $0 install|uninstall|status|run-now"; exit 2 ;;
esac
