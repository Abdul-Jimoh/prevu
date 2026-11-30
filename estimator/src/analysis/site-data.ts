// Writes the small JSON files the site reads at build time, all derived from the repo's own results: the backtest
// summary, every live closure scored by live-closure.ts, the lender analysis, the market calendar and the Base
// Sepolia addresses. Nothing here is fetched or invented; rerun it after a new result.
//
// Usage: pnpm --filter @prevu/estimator exec tsx src/analysis/site-data.ts
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CALENDAR_END, closedWindows } from "../data/calendar.js";
import { ROOT, SYMBOLS } from "../data/paths.js";

const OUT = join(ROOT, "site/src/data");
const results = join(ROOT, "estimator/results");
const read = (f: string) => JSON.parse(readFileSync(join(results, f), "utf8"));
const write = (f: string, v: unknown) => writeFileSync(join(OUT, f), JSON.stringify(v) + "\n");
mkdirSync(OUT, { recursive: true });

type Summary = {
  estimator: string; hoursBeforeReopen: number; cases: number; medianAbsBps: number; p90AbsBps: number;
  coverage: number | null; belowLower: number | null; meanBandBps: number | null; beatsBaseline: number | null;
};
const bt = read("backtest.json") as { generatedAt: string; dataThrough: string; summary: Summary[]; summaryDexEra: Summary[]; results: { close: number; reopen: number; kind: string }[] };
const closures = [...new Map(bt.results.map((r) => [r.close, { close: r.close, reopen: r.reopen, kind: r.kind }])).values()].sort((a, b) => a.close - b.close);
const DEX_ERA = Date.UTC(2026, 8, 11) / 1000; // as in backtest/run.ts
const rowsOf = (summary: Summary[]) => {
  const frozen = summary.filter((s) => s.estimator === "friday-close");
  return summary.filter((s) => s.estimator === "prevu").map((p) => {
    const f = frozen.find((x) => x.hoursBeforeReopen === p.hoursBeforeReopen)!;
    return {
      h: p.hoursBeforeReopen, cases: p.cases, prevuMedianBps: p.medianAbsBps, prevuP90Bps: p.p90AbsBps,
      frozenMedianBps: f.medianAbsBps, frozenP90Bps: f.p90AbsBps, closerPct: 100 * p.beatsBaseline!,
      coveragePct: 100 * p.coverage!, belowLowerPct: 100 * p.belowLower!, bandWidthPct: p.meanBandBps! / 100,
    };
  });
};
write("backtest.json", {
  generatedAt: bt.generatedAt, dataThrough: bt.dataThrough, closures: closures.length, stocks: SYMBOLS.length,
  first: closures[0], last: closures.at(-1),
  byHoursBeforeReopen: rowsOf(bt.summary),
  // The closures with Base DEX data (from Sep 11), where the band is fitted on past closures rather than at its wide
  // starting value: the fairer test of the band's calibration.
  trained: { closures: closures.filter((c) => c.close >= DEX_ERA).length, first: closures.find((c) => c.close >= DEX_ERA), byHoursBeforeReopen: rowsOf(bt.summaryDexEra) },
});

type Row = { symbol: string; asOf: number; fair: number; lower: number; upper: number; frozen: number; reopen: number; errBps: number; frozenErrBps: number; inBand: boolean };
const live = readdirSync(results).filter((f) => /^live-.+\.json$/.test(f)).sort().map((f) => {
  const r = read(f) as { closure: { close: string; reopen: string; kind: string }; overall: unknown; byHoursBeforeReopen: unknown; bySymbol: unknown; rows: Row[] };
  return {
    label: f.slice(5, -5), closure: r.closure, overall: r.overall, byHoursBeforeReopen: r.byHoursBeforeReopen, bySymbol: r.bySymbol,
    // The last estimate before the reopen, per stock: the one a lender would have been reading at the open.
    last: SYMBOLS.map((s) => r.rows.filter((x) => x.symbol === s).at(-1)).filter(Boolean),
    series: Object.fromEntries(SYMBOLS.map((s) => [s, r.rows.filter((x) => x.symbol === s).map((x) => [x.asOf, x.fair, x.lower, x.upper])])),
    frozen: Object.fromEntries(SYMBOLS.map((s) => [s, r.rows.find((x) => x.symbol === s)?.frozen])),
    reopen: Object.fromEntries(SYMBOLS.map((s) => [s, r.rows.find((x) => x.symbol === s)?.reopen])),
  };
});
write("live.json", live);
write("lender.json", read("lender.json"));

// Every closure the holiday list covers, so the site's market clock stays right through 2027.
const from = Date.UTC(2026, 7, 1) / 1000, to = Date.parse(`${CALENDAR_END}T00:00:00Z`) / 1000;
write("windows.json", closedWindows(from, to).map((w) => [w.close, w.reopen, w.kind === "holiday" ? 1 : 0]));

const d = JSON.parse(readFileSync(join(ROOT, "contracts/deployments/84532.json"), "utf8"));
write("deployment.json", d);
console.log(`wrote ${OUT}: backtest (${closures.length} closures), live (${live.map((l) => l.label).join(", ")}), lender, windows, deployment`);
