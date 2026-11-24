#!/usr/bin/env bash
# Keeps the testnet publisher running: every interval, capture fresh data, then sync windows, replay official rounds
# and post estimates if the market is closed. Keeps the Mac awake while it runs (caffeinate). Stop with Ctrl-C.
# Usage: scripts/publisher-loop.sh [interval seconds, default 1800; estimates expire on-chain after 3 h]
set -u
cd "$(dirname "$0")/.."
INTERVAL="${1:-1800}"
mkdir -p logs
LOG="logs/publisher-$(date -u +%Y%m%d).log"
caffeinate -i -w $$ &
while true; do
  start=$(date +%s)
  {
    echo "=== $(date -u +%FT%TZ) capture"
    pnpm -s capture 2>&1 | tail -3
    echo "=== $(date -u +%FT%TZ) tick"
    pnpm -s --filter @prevu/estimator publisher tick 2>&1 | grep -v '^\s*$'
  } | tee -a "$LOG"
  sleep $(( INTERVAL - ( $(date +%s) - start ) > 60 ? INTERVAL - ( $(date +%s) - start ) : 60 ))
done
