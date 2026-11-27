#!/usr/bin/env bash
# Linux counterpart of install-publisher-agent.sh: installs (or removes, with --uninstall) a systemd service that runs
# scripts/publisher-loop.sh from this checkout as the current user, starts at boot and restarts if it stops.
# Needs .env.local at the repo root (testnet key). Follow it with: journalctl -u prevu-publisher -f, or logs/.
set -euo pipefail
UNIT=/etc/systemd/system/prevu-publisher.service
REPO="$(cd "$(dirname "$0")/.." && pwd)"

if [[ "${1:-}" == "--uninstall" ]]; then
  sudo systemctl disable --now prevu-publisher 2>/dev/null || true
  sudo rm -f "$UNIT" && sudo systemctl daemon-reload
  echo "removed prevu-publisher"
  exit 0
fi

[[ -f "$REPO/.env.local" ]] || { echo "missing $REPO/.env.local" >&2; exit 1; }
sudo tee "$UNIT" >/dev/null <<EOF
[Unit]
Description=Prevu testnet publisher (capture + tick every 30 min)
Wants=network-online.target
After=network-online.target

[Service]
User=$(id -un)
WorkingDirectory=$REPO
Environment=PATH=$PATH
# Building the DEX trade cache peaks at ~1.6 GB; Node's default heap on a 2 GB machine is ~0.9 GB. Add swap as well.
Environment=NODE_OPTIONS=--max-old-space-size=3072
ExecStart=$REPO/scripts/publisher-loop.sh
Restart=always
RestartSec=60

[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload
sudo systemctl enable --now prevu-publisher
echo "installed prevu-publisher; follow it with: tail -f $REPO/logs/publisher-\$(date -u +%Y%m%d).log"
