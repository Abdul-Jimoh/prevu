// Runs every estimator over every recorded closed window and writes estimator/results/backtest.json.
// Usage: pnpm backtest   (from the repo root)
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dexLast, fridayClose, perpLast } from "./baselines.js";
import { buildCases, run, summarize, type Summary } from "./harness.js";
import { Sources } from "./snapshot.js";
import type { Estimator } from "./types.js";

export const ESTIMATORS: Estimator[] = [fridayClose, dexLast, perpLast];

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
console.log("\nestimator       h-before  cases miss  mean|bps| med   p90    max  beats-base  coverage  band-bps");
for (const s of summary.sort((a: Summary, b: Summary) => a.estimator.localeCompare(b.estimator) || b.hoursBeforeReopen - a.hoursBeforeReopen)) {
  console.log(`${s.estimator.padEnd(15)} ${String(s.hoursBeforeReopen).padStart(8)} ${String(s.cases).padStart(6)} ${String(s.missing).padStart(4)} ${fmt(s.meanAbsBps).padStart(9)} ${fmt(s.medianAbsBps).padStart(5)} ${fmt(s.p90AbsBps).padStart(5)} ${fmt(s.maxAbsBps).padStart(6)} ${fmt(s.beatsBaseline === null ? null : s.beatsBaseline * 100).padStart(10)}% ${fmt(s.coverage === null ? null : s.coverage * 100).padStart(8)}% ${fmt(s.meanBandBps).padStart(9)}`);
}

const outDir = fileURLToPath(new URL("../../results/", import.meta.url));
mkdirSync(outDir, { recursive: true });
writeFileSync(`${outDir}backtest.json`, JSON.stringify({
  generatedAt: new Date().toISOString(),
  estimators: ESTIMATORS.map(({ name, description }) => ({ name, description })),
  dataThrough: new Date(latestRound * 1000).toISOString(),
  skipped, summary, results,
}, null, 1));
console.log(`\nwrote ${outDir}backtest.json`);
