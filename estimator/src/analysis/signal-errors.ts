// Per horizon: how far each Prevu signal alone missed the reopen, in units of the stock's daily volatility,
// and how often each was available. Shows which signals carry information at which point in the weekend.
// Usage: pnpm --filter @prevu/estimator exec tsx src/analysis/signal-errors.ts
import { buildCases, HORIZONS_H } from "../backtest/harness.js";
import { Snapshot, Sources } from "../backtest/snapshot.js";
import { createPrevu } from "../model/prevu.js";
import { btcReturn } from "../model/signals.js";

const src = new Sources();
const latest = Math.max(...Object.values(src.feeds).map((f) => f.rows.at(-1)!.t));
const { cases } = buildCases(src, Date.UTC(2026, 8, 11) / 1000, latest);
const prevu = createPrevu();
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[s.length >> 1]! : NaN; };
console.log(`${cases.length} DEX-era cases. Columns: signal median|z| (available n); z = (reopen return - signal) / daily vol`);
for (const h of HORIZONS_H) {
  const acc: Record<string, number[]> = {};
  for (const c of cases) {
    const ctx = { symbol: c.symbol, window: c.window, lastClose: c.lastClose, data: new Snapshot(src, c.window.reopen - h * 3600) };
    if (ctx.data.asOf <= c.window.close) continue;
    const f = prevu.features(ctx);
    const y = Math.log(c.target.price / c.lastClose.price);
    for (const [k, x] of Object.entries(f.x)) (acc[k] ??= []).push(Math.abs(y - x!) / f.s);
    // MSTR's own close, so BTC (MSTR only) is compared like for like.
    if (c.symbol === "MSTR") (acc["close(MSTR)"] ??= []).push(Math.abs(y) / f.s);
    if (c.symbol === "MSTR") { const b = btcReturn(ctx.data, c.lastClose.t); if (b !== undefined) (acc.btc ??= []).push(Math.abs(y - b) / f.s); }
  }
  console.log(`h=${String(h).padStart(5)}  ` + Object.entries(acc).map(([k, z]) => `${k} ${median(z).toFixed(2)} (${z.length})`).join("  "));
}
