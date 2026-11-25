#!/usr/bin/env bash
# Installs (or removes, with --uninstall) a macOS launchd agent that runs scripts/publisher-loop.sh in the background:
# it starts at login, restarts if it stops, and keeps running with the terminal closed. Logs go to logs/.
# A network outage only makes ticks fail until it returns (estimates expire after 3 h and the Prevu feed pauses).
# The Mac must stay on and awake: plugged in, lid open (the loop's caffeinate stops idle sleep, not lid-close sleep).
set -euo pipefail
LABEL=xyz.prevu.publisher
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
REPO="$(cd "$(dirname "$0")/.." && pwd)"

if [[ "${1:-}" == "--uninstall" ]]; then
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
  rm -f "$PLIST"
  echo "removed $LABEL"
  exit 0
fi

mkdir -p "$REPO/logs" "$HOME/Library/LaunchAgents"
cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>$REPO/scripts/publisher-loop.sh</string></array>
  <key>WorkingDirectory</key><string>$REPO</string>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>$PATH</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>60</integer>
  <key>StandardOutPath</key><string>$REPO/logs/agent.out.log</string>
  <key>StandardErrorPath</key><string>$REPO/logs/agent.err.log</string>
</dict>
</plist>
EOF
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "installed $LABEL; follow it with: tail -f $REPO/logs/publisher-\$(date -u +%Y%m%d).log"
