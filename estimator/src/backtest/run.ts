// Runs every estimator over every recorded closed window and writes estimator/results/backtest.json.
// Usage: pnpm backtest   (from the repo root)
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dexLast, fridayClose, perpLast } from "./baselines.js";
import { buildCases, run, summarize, type Result, type Summary } from "./harness.js";
import { createPrevu } from "../model/prevu.js";
import { Sources } from "./snapshot.js";
import type { Estimator } from "./types.js";

export const ESTIMATORS: Estimator[] = [fridayClose, dexLast, perpLast, createPrevu()];

const FROM = Date.UTC(2026, 7, 1) / 1000; // the feeds' phase 2 history starts 2026-08-05
const src = new Sources();
const latestRound = Math.max(...Object.values(src.feeds).map((f) => f.rows.at(-1)!.t));
const { cases, skipped } = buildCases(src, FROM, latestRound);
const results = run(src, cases, ESTIMATORS);
const summary = summarize(results);

const ages = cases.map((c) => c.baselineAgeH).sort((a, b) => a - b);
const windows = [...new Set(cases.map((c) => c.window.reopen))].length;
console.log(`${cases.length} cases (${windows} closed windows × stocks); skipped ${skipped.length}`);
for (const s of skipped) console.log(`  skipped ${s}`);
console.log(`baseline age at close (h): median ${ages[ages.length >> 1]!.toFixed(1)}, p90 ${ages[Math.floor(ages.length * 0.9)]!.toFixed(1)}, max ${ages.at(-1)!.toFixed(1)}`);

const fmt = (x: number | null, d = 0) => (x === null || Number.isNaN(x) ? "–" : x.toFixed(d));
function table(title: string, rows: Summary[]) {
  console.log(`\n${title}`);
  console.log("estimator       h-before  cases miss  mean|bps| med  med*   p90    max  beats-base  coverage  band-bps  <lower");
  for (const s of rows.sort((a, b) => a.estimator.localeCompare(b.estimator) || b.hoursBeforeReopen - a.hoursBeforeReopen)) {
    console.log(`${s.estimator.padEnd(15)} ${String(s.hoursBeforeReopen).padStart(8)} ${String(s.cases).padStart(6)} ${String(s.missing).padStart(4)} ${fmt(s.meanAbsBps).padStart(9)} ${fmt(s.medianAbsBps).padStart(4)} ${fmt(s.medianAbsRobustBps).padStart(5)} ${fmt(s.p90AbsBps).padStart(5)} ${fmt(s.maxAbsBps).padStart(6)} ${fmt(s.beatsBaseline === null ? null : s.beatsBaseline * 100).padStart(10)}% ${fmt(s.coverage === null ? null : s.coverage * 100).padStart(8)}% ${fmt(s.meanBandBps).padStart(9)} ${fmt(s.belowLower === null ? null : s.belowLower * 100, 1).padStart(6)}%`);
  }
}
const DEX_ERA = Date.UTC(2026, 8, 11) / 1000; // first window with DEX data: Sep 11–13
const dexEra = (r: Result) => r.close >= DEX_ERA;
table("All windows (med* = median vs the robust 30-minute reopen target)", summary);
const summaryDexEra = summarize(results.filter(dexEra));
table(`DEX era only (windows closing on or after ${new Date(DEX_ERA * 1000).toISOString().slice(0, 10)})`, summaryDexEra);

const outDir = fileURLToPath(new URL("../../results/", import.meta.url));
mkdirSync(outDir, { recursive: true });
writeFileSync(`${outDir}backtest.json`, JSON.stringify({
  generatedAt: new Date().toISOString(),
  estimators: ESTIMATORS.map(({ name, description }) => ({ name, description })),
  dataThrough: new Date(latestRound * 1000).toISOString(),
  skipped, summary, summaryDexEra, results,
}, null, 1));
console.log(`\nwrote ${outDir}backtest.json`);
