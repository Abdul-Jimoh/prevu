#!/usr/bin/env bash
# Keeps the testnet publisher running: every interval, capture fresh data, then sync windows, replay official rounds
# and post estimates if the market is closed. Stop with Ctrl-C (or scripts/install-publisher-agent.sh --uninstall).
# Usage: scripts/publisher-loop.sh [interval seconds, default 1800; estimates expire on-chain after 3 h]
# Sleep: caffeinate -i stops idle sleep, -s stops system sleep while on mains power. Closing the lid on battery still
# sleeps the Mac: keep it plugged in. After a failed round (e.g. no network after waking) it retries in 2 minutes.
set -u
cd "$(dirname "$0")/.."
INTERVAL="${1:-1800}"
RETRY=120
mkdir -p logs
if command -v caffeinate >/dev/null; then caffeinate -i -s -w $$ & fi # macOS only; a server doesn't sleep
while true; do
  start=$(date +%s)
  LOG="logs/publisher-$(date -u +%Y%m%d).log"
  (
    echo "=== $(date -u +%FT%TZ) capture"
    pnpm -s capture 2>&1 | tail -3
    echo "=== $(date -u +%FT%TZ) tick"
    pnpm -s --filter @prevu/estimator publisher tick 2>&1 | grep -v '^\s*$'
    exit "${PIPESTATUS[0]}"
  ) > >(tee -a "$LOG") 2>&1
  status=$?
  wait_s=$(( INTERVAL - ( $(date +%s) - start ) ))
  if [ "$status" -ne 0 ]; then
    wait_s=$RETRY
    echo "=== $(date -u +%FT%TZ) tick failed (exit $status); retrying in ${RETRY}s" | tee -a "$LOG"
  fi
  sleep $(( wait_s > 60 ? wait_s : 60 ))
done
