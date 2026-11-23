// Compares Prevu band variants on the same cases (all fitted walk-forward). Used to choose the shipped settings;
// the variants and their results are reported, not just the winner.
// Usage: pnpm --filter @prevu/estimator exec tsx src/analysis/band-variants.ts
import { buildCases, run, summarize } from "../backtest/harness.js";
import { Sources } from "../backtest/snapshot.js";
import { fridayClose } from "../backtest/baselines.js";
import { createPrevu } from "../model/prevu.js";

const src = new Sources();
const latest = Math.max(...Object.values(src.feeds).map((f) => f.rows.at(-1)!.t));
const { cases } = buildCases(src, Date.UTC(2026, 7, 1) / 1000, latest);
const variants = [
  createPrevu({ name: "v30" }),
  createPrevu({ name: "v10", volDays: 10 }),
  createPrevu({ name: "v30+regime", regime: true }),
  createPrevu({ name: "v10+regime", volDays: 10, regime: true }),
  createPrevu({ name: "v10+regime+conf", volDays: 10, regime: true, conformal: true }),
  createPrevu({ name: "v10+reg+conf+asym", volDays: 10, regime: true, conformal: true, asymmetric: true }),
];
const results = run(src, cases, [fridayClose, ...variants]).filter((r) => r.close >= Date.UTC(2026, 8, 11) / 1000);
const pct = (x: number | null) => (x === null ? "–" : (x * 100).toFixed(0).padStart(3) + "%");
console.log("variant            h   med  beats  cover  <lower  band-bps");
for (const s of summarize(results).filter((x) => x.estimator !== "friday-close")
  .sort((a, b) => a.estimator.localeCompare(b.estimator) || b.hoursBeforeReopen - a.hoursBeforeReopen))
  console.log(`${s.estimator.padEnd(16)} ${String(s.hoursBeforeReopen).padStart(5)} ${s.medianAbsBps.toFixed(0).padStart(4)} ${pct(s.beatsBaseline)}  ${pct(s.coverage)}   ${pct(s.belowLower)}  ${s.meanBandBps!.toFixed(0).padStart(6)}`);
