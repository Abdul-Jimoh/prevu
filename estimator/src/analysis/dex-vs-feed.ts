// While the market is open, how far is each stock's Base DEX price from its official feed?
// This tells whether the token's DEX price tracks the feed's value one-for-one (the feeds report total-return
// value per token) and how noisy each quote asset is, before the DEX price is used as a weekend signal. The feed's
// own ±0.5% deviation threshold sets the floor on how close the two can look.
// Usage: pnpm --filter @prevu/estimator exec tsx src/analysis/dex-vs-feed.ts
import { loadDexTrades } from "../data/dex.js";
import { loadFeed } from "../data/feeds.js";
import { closedLookup } from "../data/calendar.js";
import { SYMBOLS } from "../data/paths.js";
import { UsdConverter } from "../data/usd.js";

const q = (xs: number[], p: number) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]!; };
const usd = new UsdConverter();
const dex = loadDexTrades();
const closed = closedLookup(Date.UTC(2026, 7, 1) / 1000, Date.now() / 1000);
console.log("symbol quote     trades   median bps   p10    p90   |p95|");
for (const s of SYMBOLS) {
  const feed = loadFeed(s);
  const by: Record<string, number[]> = {};
  for (const tr of dex[s].rows) {
    if (tr.stock === 0 || closed(tr.t)) continue; // swaps only, market open only
    // The feed moves only on a 0.5% deviation, so its last value is within about ±50 bps of the live price.
    const r = feed.lastBefore(tr.t);
    if (!r) continue;
    const p = usd.usdPrice(tr);
    if (p === undefined) continue;
    (by[tr.quote] ??= []).push((p / r.price - 1) * 1e4);
  }
  for (const [quote, xs] of Object.entries(by)) {
    if (xs.length < 50) continue;
    const abs = xs.map(Math.abs);
    console.log(`${s.padEnd(6)} ${quote.padEnd(5)} ${String(xs.length).padStart(9)} ${q(xs, 0.5).toFixed(1).padStart(12)} ${q(xs, 0.1).toFixed(0).padStart(6)} ${q(xs, 0.9).toFixed(0).padStart(6)} ${q(abs, 0.95).toFixed(0).padStart(7)}`);
  }
}
