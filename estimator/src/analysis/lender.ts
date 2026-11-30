// What each collateral policy would have meant for a lender over the backtest's weekends: how often it valued the
// collateral above where the stock reopened (credit the lender shouldn't have given), by how much, and how much credit
// it gave relative to the reopen value. Reads estimator/results/backtest.json, writes estimator/results/lender.json.
//
// Policies, all at one point in time before the reopen:
//   frozen    the official feed's Friday close (what a lender sees today)
//   haircut   the Friday close cut by a fixed weekend haircut, chosen walk-forward: the 95th percentile of how far the
//             close sat above the reopen on earlier closures only (the best a lender can do without a live signal)
//   strict    the same, at the 99th percentile: a stricter discount that gives about as much credit as Prevu, so the
//             two can be compared at matched credit (suggested by an outside review, 2026-11-30)
//   prevu     Prevu's lower band (walk-forward, targets 90% two-sided coverage, so about 5% of reopens fall below it)
//
// Usage: pnpm --filter @prevu/estimator exec tsx src/analysis/lender.ts
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "../data/paths.js";

type Case = {
  estimator: string; symbol: string; close: number; reopen: number; hoursBeforeReopen: number;
  target: number; lastClose: number; estimate: { fair: number; lower: number; upper: number } | null;
};
export type PolicyStats = { overValuedPct: number; worstOverPct: number; totalExcessPct: number; meanCreditPct: number };

const MIN_PAST = 20; // closures × stocks seen before a haircut is set
const QUANTILE = 0.95;
const STRICT = 0.99;
const r2 = (x: number) => Math.round(x * 100) / 100;

export function haircutFrom(pastGaps: number[], q = QUANTILE) {
  const s = [...pastGaps].sort((a, b) => a - b);
  return Math.max(0, s[Math.ceil(q * s.length) - 1]!);
}

/** Each value is policy value / reopen value - 1; positive means the policy over-valued the collateral. */
export function stats(v: number[]): PolicyStats {
  const over = v.filter((x) => x > 0);
  return {
    overValuedPct: r2((100 * over.length) / v.length),
    worstOverPct: r2(100 * Math.max(0, ...v)),
    totalExcessPct: r2(100 * over.reduce((a, b) => a + b, 0)),
    meanCreditPct: r2(100 * (1 + v.reduce((a, b) => a + b, 0) / v.length)),
  };
}

export function lenderAnalysis(cases: Case[]) {
  const rows = cases.filter((c) => c.estimator === "prevu" && c.estimate);
  const horizons = [...new Set(rows.map((r) => r.hoursBeforeReopen))].sort((a, b) => b - a);
  return horizons.map((h) => {
    const rs = rows.filter((r) => r.hoursBeforeReopen === h).sort((a, b) => a.close - b.close);
    const v = { frozen: [] as number[], haircut: [] as number[], strict: [] as number[], prevu: [] as number[] };
    const haircuts: number[] = [], stricts: number[] = [];
    for (const r of rs) {
      const past = rs.filter((p) => p.reopen <= r.close).map((p) => p.lastClose / p.target - 1);
      if (past.length < MIN_PAST) continue;
      const k = haircutFrom(past);
      haircuts.push(k);
      const ks = haircutFrom(past, STRICT);
      stricts.push(ks);
      v.strict.push((r.lastClose * (1 - ks)) / r.target - 1);
      v.frozen.push(r.lastClose / r.target - 1);
      v.haircut.push((r.lastClose * (1 - k)) / r.target - 1);
      v.prevu.push(r.estimate!.lower / r.target - 1);
    }
    return {
      hoursBeforeReopen: h, cases: v.prevu.length,
      haircutRangePct: [r2(100 * Math.min(...haircuts)), r2(100 * Math.max(...haircuts))],
      strictRangePct: [r2(100 * Math.min(...stricts)), r2(100 * Math.max(...stricts))],
      frozen: stats(v.frozen), haircut: stats(v.haircut), strict: stats(v.strict), prevu: stats(v.prevu),
    };
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const bt = JSON.parse(readFileSync(join(ROOT, "estimator/results/backtest.json"), "utf8")) as { dataThrough: string; results: Case[] };
  const out = {
    note: "Each policy's collateral value against the first official round after the reopen, over the backtest's closures. The haircut is set walk-forward from earlier closures only (95th percentile of the close's excess over the reopen; 'strict' uses the 99th, which gives about as much credit as Prevu); Prevu's lower band is walk-forward too. Cases before 20 earlier observations are skipped for all three.",
    dataThrough: bt.dataThrough,
    byHoursBeforeReopen: lenderAnalysis(bt.results),
  };
  const file = join(ROOT, "estimator/results/lender.json");
  writeFileSync(file, JSON.stringify(out, null, 2) + "\n");
  for (const r of out.byHoursBeforeReopen)
    console.log(`${String(r.hoursBeforeReopen).padStart(5)} h n=${r.cases}  over-valued: frozen ${r.frozen.overValuedPct}%  haircut ${r.haircut.overValuedPct}%  strict ${r.strict.overValuedPct}%  prevu ${r.prevu.overValuedPct}%  | worst ${r.strict.worstOverPct} / ${r.prevu.worstOverPct}  | credit ${r.frozen.meanCreditPct} / ${r.haircut.meanCreditPct} / ${r.strict.meanCreditPct} / ${r.prevu.meanCreditPct}`);
  console.log(`wrote ${file}`);
}
