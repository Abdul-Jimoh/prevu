// Chooses Prevu's band settings with a fixed rule on selection windows only, and reports every variant on held-out
// windows too. Disclosure: the rule was written after an earlier comparison on all windows had been seen, and the
// pick is a near-tie (vol10+regime+asym 4.7% vs vol30+regime+asym 5.0% lower breach on the selection windows).
// All variants are fitted walk-forward like the shipped model.
// Update 2026-11-25: with the 47 h and 42 h horizons added (all horizons pooled), no variant meets the 85% coverage
// bar on the selection windows, so the rule's fallback (lowest lower-band breach rate) decides; it picks the same
// settings (vol10+regime+asym, 5.2% breach, 79.4% coverage). The earlier horizons' results are unchanged.
//
//   Selection windows: DEX-era windows (closing on/after 2026-09-11) that close before 2026-10-20.
//   Held-out windows:  windows closing on/after 2026-10-20 — not used for the choice.
//   Rule: among variants whose selection-window lower-band breach rate (all horizons pooled) is ≤ 5% and coverage
//         ≥ 85%, pick the narrowest mean band; if none qualifies, pick the lowest breach rate.
//
// Usage: pnpm --filter @prevu/estimator exec tsx src/analysis/band-variants.ts
import { buildCases, run, type Result } from "../backtest/harness.js";
import { Sources } from "../backtest/snapshot.js";
import { createPrevu, SHIPPED, type PrevuOptions } from "../model/prevu.js";

const DEX_ERA = Date.UTC(2026, 8, 11) / 1000;
const HOLDOUT = Date.UTC(2026, 9, 20) / 1000;

const grid: PrevuOptions[] = [];
for (const volDays of [10, 30]) for (const regime of [false, true]) for (const asymmetric of [false, true])
  grid.push({ volDays, regime, asymmetric, finiteSample: true, btc: false });
grid.push({ ...SHIPPED, btc: true });
const label = (o: PrevuOptions) => `vol${o.volDays}${o.regime ? "+regime" : ""}${o.asymmetric ? "+asym" : ""}${o.btc ? "+btc" : ""}`;

const src = new Sources();
const latest = Math.max(...Object.values(src.feeds).map((f) => f.rows.at(-1)!.t));
const { cases } = buildCases(src, Date.UTC(2026, 7, 1) / 1000, latest);
const variants = grid.map((o) => createPrevu({ ...o, name: label(o) }));
const results = run(src, cases, variants);

type Score = { n: number; coverage: number; below: number; band: number };
function score(rs: Result[]): Score {
  const b = rs.filter((r) => r.estimate);
  return {
    n: b.length,
    coverage: b.filter((r) => r.target >= r.estimate!.lower && r.target <= r.estimate!.upper).length / b.length,
    below: b.filter((r) => r.target < r.estimate!.lower).length / b.length,
    band: b.reduce((a, r) => a + (r.estimate!.upper - r.estimate!.lower) / r.estimate!.fair * 1e4, 0) / b.length,
  };
}
const pct = (x: number) => `${(x * 100).toFixed(1).padStart(5)}%`;
const rows = grid.map((o) => {
  const mine = results.filter((r) => r.estimator === label(o));
  return {
    o, name: label(o),
    sel: score(mine.filter((r) => r.close >= DEX_ERA && r.close < HOLDOUT)),
    hold: score(mine.filter((r) => r.close >= HOLDOUT)),
  };
});
console.log("variant                  | selection: cover  <lower   band | held-out: cover  <lower   band");
for (const r of rows)
  console.log(`${r.name.padEnd(24)} |          ${pct(r.sel.coverage)} ${pct(r.sel.below)} ${r.sel.band.toFixed(0).padStart(6)} |         ${pct(r.hold.coverage)} ${pct(r.hold.below)} ${r.hold.band.toFixed(0).padStart(6)}`);
const ok = rows.filter((r) => r.sel.below <= 0.05 && r.sel.coverage >= 0.85);
const pick = ok.length ? ok.reduce((a, b) => (b.sel.band < a.sel.band ? b : a)) : rows.reduce((a, b) => (b.sel.below < a.sel.below ? b : a));
console.log(`\nselection cases ${rows[0]!.sel.n}, held-out cases ${rows[0]!.hold.n}`);
console.log(`rule picks: ${pick.name} (${ok.length} variants qualified)`);
console.log(`SHIPPED in prevu.ts: ${label(SHIPPED)}${label(SHIPPED) === pick.name ? " (matches)" : " (DOES NOT MATCH — update SHIPPED)"}`);
