// Scores every estimate the live publisher put on-chain during one closure against the first official Base mainnet
// round after the reopen, and against the frozen price (the last official round before the close). Read-only: it
// needs no key. Writes estimator/results/live-<label>.json.
//
// Usage: pnpm --filter @prevu/estimator exec tsx src/analysis/live-closure.ts <any time inside the closure, ISO> <label>
//   e.g. 2026-11-26T12:00Z thanksgiving-2026
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createPublicClient, http, type Address } from "viem";
import { baseSepolia } from "viem/chains";
import { windowAt } from "../data/calendar.js";
import { RAW, ROOT, SYMBOLS } from "../data/paths.js";
import { loadDeployment, ORACLE_ABI } from "../publisher/chain.js";

const [at, label] = process.argv.slice(2);
if (!at || !label) throw new Error("usage: live-closure.ts <time inside the closure> <label>");
const w = windowAt(Date.parse(at) / 1000);
if (!w) throw new Error(`${at} is not inside a closed window`);

const d = loadDeployment(84532);
const pub = createPublicClient({ chain: baseSepolia, transport: http(process.env.PREVU_READ_RPC ?? "https://sepolia.base.org") });
type Est = { fair: bigint; lower: bigint; upper: bigint; asOf: bigint; publishedAt: bigint };
const px = (v: bigint | string) => Number(v) / 1e8;
const bps = (x: number, a: number) => Math.round((1e5 * (x - a)) / a) / 10;
const median = (v: number[]) => {
  const s = [...v].sort((p, q) => p - q), m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

type Row = {
  symbol: string; round: number; asOf: number; hoursBeforeReopen: number; fair: number; lower: number; upper: number;
  frozen: number; reopen: number; reopenAt: number; errBps: number; frozenErrBps: number; inBand: boolean; bandWidthPct: number;
};
const rows: Row[] = [];
let late = 0;
for (const s of SYMBOLS) {
  const rounds = (JSON.parse(readFileSync(join(RAW, "feeds", `${s}.json`), "utf8")) as { rounds: { answer: string; updatedAt: number }[] }).rounds;
  const frozenRound = rounds.filter((r) => r.updatedAt < w.close).at(-1)!;
  const reopenRound = rounds.find((r) => r.updatedAt >= w.reopen);
  if (!reopenRound) throw new Error(`${s}: no official round after the reopen yet; run a capture first`);
  const frozen = px(frozenRound.answer), reopen = px(reopenRound.answer);
  const [, latest] = (await pub.readContract({ address: d.oracle, abi: ORACLE_ABI, functionName: "assets", args: [d[s].token as Address] })) as readonly [Address, bigint];
  for (let r = latest; r >= 1n; r--) {
    const e = (await pub.readContract({ address: d.oracle, abi: ORACLE_ABI, functionName: "estimate", args: [d[s].token, r] })) as Est;
    if (Number(e.asOf) < w.close) break; // older closures
    if (Number(e.asOf) >= w.reopen) continue;
    // Only estimates on-chain before the reopen count: one posted later can't show it was made without the answer.
    if (Number(e.publishedAt) >= w.reopen) { late++; continue; }
    const fair = px(e.fair), lower = px(e.lower), upper = px(e.upper);
    rows.push({
      symbol: s, round: Number(r), asOf: Number(e.asOf), hoursBeforeReopen: Math.round((w.reopen - Number(e.asOf)) / 360) / 10,
      fair, lower, upper, frozen, reopen, reopenAt: reopenRound.updatedAt,
      errBps: bps(fair, reopen), frozenErrBps: bps(frozen, reopen), inBand: reopen >= lower && reopen <= upper,
      bandWidthPct: Math.round((1e4 * (upper - lower)) / fair) / 100,
    });
  }
}
rows.sort((a, b) => a.asOf - b.asOf || a.symbol.localeCompare(b.symbol));

if (late) console.log(`${late} estimates posted on-chain after the reopen: not scored`);
const summarise = (rs: typeof rows) => ({
  estimates: rs.length,
  inBandPct: Math.round((1000 * rs.filter((r) => r.inBand).length) / rs.length) / 10,
  beatFrozenPct: Math.round((1000 * rs.filter((r) => Math.abs(r.errBps) < Math.abs(r.frozenErrBps)).length) / rs.length) / 10,
  medianAbsErrBps: median(rs.map((r) => Math.abs(r.errBps))),
  medianAbsFrozenErrBps: median(rs.map((r) => Math.abs(r.frozenErrBps))),
  medianBandWidthPct: median(rs.map((r) => r.bandWidthPct)),
});
const buckets = [[0, 1], [1, 6], [6, 12], [12, 24], [24, 48]] as const;
const out = {
  closure: { close: new Date(w.close * 1000).toISOString(), reopen: new Date(w.reopen * 1000).toISOString(), kind: w.kind },
  note: "Every estimate published live on Base Sepolia during the closure and on-chain before the reopen (lateAfterReopen counts those posted later, which are not scored), scored against the first Base mainnet Chainlink round after the reopen. The frozen price is the last official round before the close.",
  lateAfterReopen: late,
  firstAsOf: rows.length ? new Date(rows[0]!.asOf * 1000).toISOString() : null,
  overall: summarise(rows),
  byHoursBeforeReopen: Object.fromEntries(buckets.map(([lo, hi]) => [`${lo}-${hi}h`, rows.filter((r) => r.hoursBeforeReopen > lo && r.hoursBeforeReopen <= hi)])
    .filter(([, rs]) => (rs as typeof rows).length).map(([k, rs]) => [k, summarise(rs as typeof rows)])),
  bySymbol: Object.fromEntries(SYMBOLS.map((s) => [s, summarise(rows.filter((r) => r.symbol === s))])),
  rows,
};
const file = join(ROOT, "estimator/results", `live-${label}.json`);
writeFileSync(file, JSON.stringify(out, null, 2) + "\n");
console.log(JSON.stringify({ overall: out.overall, byHoursBeforeReopen: out.byHoursBeforeReopen }, null, 2));
console.log(Object.entries(out.bySymbol).map(([s, v]) => `${s} in band ${v.inBandPct}% beat ${v.beatFrozenPct}% err ${v.medianAbsErrBps} vs frozen ${v.medianAbsFrozenErrBps} bps, band ${v.medianBandWidthPct}%`).join("\n"));
console.log(`wrote ${file}`);
