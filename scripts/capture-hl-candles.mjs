// Snapshots Hyperliquid candles for the trade.xyz equity perps (and BTC). The public API only serves the latest
// ~5000 candles per interval, so history rolls away; re-run this to extend the record. Each run merges into
// data/raw/hl/<coin>_<interval>.json keyed by candle open time.
// Usage: node scripts/capture-hl-candles.mjs
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";

const API = "https://api.hyperliquid.xyz/info";
const OUT = "data/raw/hl";
const COINS = ["AAPL", "AMZN", "GOOGL", "META", "MSFT", "MSTR", "NVDA", "SNDK", "SPCX", "TSLA", "ANT", "CRCL", "INTC"]
  .map((s) => `xyz:${s}`).concat(["BTC", "ETH"]); // BTC and ETH convert cbBTC- and WETH-quoted pool prices to USD
const INTERVALS = { "1h": 3_600_000, "15m": 900_000, "5m": 300_000, "1m": 60_000 };

async function candles(coin, interval, startTime, endTime) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(API, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: "candleSnapshot", req: { coin, interval, startTime, endTime } }),
    });
    if (res.ok) return res.json();
    if (attempt >= 5) throw new Error(`${coin} ${interval}: HTTP ${res.status}`);
    await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
  }
}

mkdirSync(OUT, { recursive: true });
const now = Date.now();
for (const coin of COINS) {
  for (const [interval, ms] of Object.entries(INTERVALS)) {
    const file = `${OUT}/${coin.replace(":", "_")}_${interval}.json`;
    const prev = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { candles: [] };
    const byT = new Map(prev.candles.map((c) => [c.t, c]));
    // Ask for more than the API keeps; it returns what it still has.
    const got = await candles(coin, interval, now - 6000 * ms, now);
    for (const c of got) byT.set(c.t, c);
    const merged = [...byT.values()].sort((a, b) => a.t - b.t);
    writeFileSync(file, JSON.stringify({ coin, interval, source: API, lastCapturedAt: new Date(now).toISOString(), candles: merged }));
    const f = (t) => new Date(t).toISOString().slice(0, 16);
    console.error(`${coin} ${interval}: +${got.length} → ${merged.length} (${f(merged[0].t)} .. ${f(merged.at(-1).t)})`);
    await new Promise((r) => setTimeout(r, 300));
  }
}
