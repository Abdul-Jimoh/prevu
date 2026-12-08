// Prevu publisher: syncs the closed-window schedule, replays recorded official rounds and posts estimates to the
// testnet oracle. Testnet only.
//
// Usage: pnpm --filter @prevu/estimator publisher <command> [--at <ISO time>] [--dry-run] [--allow-early]
//   estimate   print the estimates for now (or --at) without touching the chain
//   windows    append the calendar's closed windows to the oracle
//   replay     replay recorded Base mainnet rounds into the official-feed stand-ins (fresh replays start --since days ago)
//   publish    compute and post estimates (refuses when the market is open, the data is stale, or > 48 h before the reopen)
//   tick       windows + replay + publish (if the market is closed)
// Env (from .env.local at the repo root): PRIVATE_KEY (testnet), PREVU_RPC, PREVU_CHAIN_ID (84532 or 31337).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { Sources } from "../backtest/snapshot.js";
import { CALENDAR_END, windowAt } from "../data/calendar.js";
import { ROOT } from "../data/paths.js";
import { connect, loadDeployment, publishEstimates, replayRounds, syncWindows } from "./chain.js";
import { dataHorizon, liveEstimates, MAX_DATA_LAG, staleSources } from "./live.js";

const envFile = join(ROOT, ".env.local");
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*"?([^"\n]*)"?\s*$/);
    if (m && process.env[m[1]!] === undefined) process.env[m[1]!] = m[2]!;
  }
}

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    at: { type: "string" }, "dry-run": { type: "boolean" }, "allow-early": { type: "boolean" },
    "allow-stale": { type: "boolean" }, since: { type: "string", default: "14" },
  },
});
const cmd = positionals[0] ?? "estimate";
const chainId = Number(process.env.PREVU_CHAIN_ID ?? 84532);
const rpc = process.env.PREVU_RPC ?? (chainId === 31337 ? "http://127.0.0.1:8545" : "https://sepolia.base.org");
// Wall-clock time for `estimate`; the chain's clock once connected (so a local anvil can sit in a past weekend).
let now = Math.floor(Date.now() / 1000);
let at = values.at ? Math.floor(Date.parse(values.at) / 1000) : now;
const iso = (t: number) => new Date(t * 1000).toISOString().slice(0, 16) + "Z";

function chain() {
  const key = process.env.PRIVATE_KEY;
  if (!key) throw new Error("PRIVATE_KEY is not set (put a testnet-only key in .env.local)");
  const c = connect(rpc, (key.startsWith("0x") ? key : `0x${key}`) as `0x${string}`, chainId);
  return { c, d: loadDeployment(chainId) };
}

function estimate() {
  const horizon = dataHorizon();
  const behind = staleSources(horizon, at);
  if (behind.length && !values["allow-stale"]) {
    console.error(`data not captured up to ${iso(at)} (minus ${MAX_DATA_LAG / 60} min): ${behind.map(([k, t]) => `${k} ${iso(t)}`).join(", ")}`);
    console.error("run `pnpm capture` first, or pass --allow-stale");
    return { estimates: [], refused: [] };
  }
  const r = liveEstimates(new Sources(), at, { allowEarly: values["allow-early"] });
  for (const e of r.estimates) {
    const { fair, lower, upper } = e.estimate;
    console.log(`${e.symbol.padEnd(5)} close ${e.lastClose.toFixed(2).padStart(8)}  fair ${fair.toFixed(2).padStart(8)}  band [${lower.toFixed(2)}, ${upper.toFixed(2)}]  ${e.hoursBeforeReopen.toFixed(1)} h before reopen  signals: ${e.signals.join("+") || "close only"}${e.flag ? `  FLAG ${e.flag}` : ""}${e.modelUpper !== undefined ? `  top trimmed from ${e.modelUpper.toFixed(2)} to fit the oracle` : ""}`);
  }
  for (const x of r.refused) console.log(`${x.symbol.padEnd(5)} refused: ${x.reason}`);
  // The dashboard reads this file.
  const dir = join(ROOT, "estimator/results/live");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "latest.json"), JSON.stringify({ asOf: at, computedAt: now, dataHorizon: horizon, ...r }, null, 1));
  return r;
}

async function main() {
  if (cmd === "estimate") { estimate(); return; }
  if (!["windows", "replay", "publish", "tick"].includes(cmd)) throw new Error(`unknown command ${cmd}`);
  const { c, d } = chain();
  now = Number((await c.pub.getBlock()).timestamp);
  if (!values.at) at = now;
  console.log(`chain ${chainId} via ${rpc} at ${iso(now)}, sender ${c.account}, oracle ${d.oracle}`);
  if (at > now) throw new Error(`--at ${iso(at)} is after the chain's time ${iso(now)}`);
  if (cmd === "windows" || cmd === "tick") {
    // Keep about 90 days of closures on-chain (the adapters need at least 7), up to the end of the holiday list.
    const end = Math.min(now + 90 * 86400, Date.parse(`${CALENDAR_END}T00:00:00Z`) / 1000);
    console.log("windows:", await syncWindows(c, d, now - 30 * 86400, end));
  }
  if (cmd === "replay" || cmd === "tick") {
    console.log("replayed rounds:", await replayRounds(c, d, now - Number(values.since) * 86400));
  }
  if (cmd === "publish" || cmd === "tick") {
    if (!windowAt(at)) { console.log(`market open at ${iso(at)}: nothing to publish`); return; }
    const r = estimate();
    if (values["dry-run"]) return;
    // Flagged (early) estimates are only posted with --allow-early, which liveEstimates already required.
    for (const x of await publishEstimates(c, d, r.estimates)) console.log(`${x.symbol.padEnd(5)} ${x.status}${x.hash ? ` ${x.hash}` : ""}`);
  }
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
