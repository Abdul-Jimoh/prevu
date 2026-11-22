// Captures swap events for every known Base DEX pool of the tokenized stocks, oldest block first.
// Free public RPCs prune history (publicnode keeps ~9M blocks; at 0.2 s blocks that is ~3 weeks), so this
// snapshot is what makes the backtest reproducible. Output: data/raw/swaps/<fromBlock>.jsonl.gz, one per chunk;
// the first line of each file is a header with the block range, its timestamps and the RPC used.
// A log is identified by (block, logIndex); re-fetch it with eth_getLogs on that block to verify any row.
// Usage: node scripts/capture-dex-swaps.mjs [--from <block>] [--to <block>] [--pools <file>] [--exclude <file,...>] [--out <dir>]
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { createHash } from "node:crypto";

const RPC = process.env.LOGS_RPC_URL ?? "https://base-rpc.publicnode.com";
const POOL_MANAGER_V4 = "0x498581ff718922c3f8e6a244956af099b2652b2b";
const ADDRESSES_PER_QUERY = 10; // publicnode's cap
const MAX_SPAN = 50_000; // publicnode's cap
const TARGET_LOGS = 20_000; // grow or shrink the block span to keep responses near this size
const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => (v.startsWith("--") ? [...a, [v.slice(2), arr[i + 1]]] : a), []));
const OUT = args.out ?? "data/raw/swaps";
const STATE = `${OUT}/_state.json`;

const T = {
  v3Swap: "0xc42079f94a6350d7e6235f29174924f928cc2ac818eb64fed8004e115fbcca67", // Uniswap v3 / Slipstream
  v4Swap: "0x40e9cecb9f5f1f1c5b9c97dec2917b7ee92e57ba5563708daca94dd84ad7112f",
  aeroV2Swap: "0xb3e2773606abfd36b5bd91394b3a54d1398336c65005baf7bf7a05efeffaf75b",
  uniV2Swap: "0xd78ad95fa46c994b6551d0da85fc275fe613ce37657fb8d5e3d130840159d822",
  algebraSwap: "0x121cb44ee54098b1a04743c487e7460d8dd429b27f88b1f4d4767396e1a59f79",
  v2Sync: "0xcf2aa50876cdfbb541206f89af0ee78d44a2abf8d328e37fa4917f982149848a", // v2 reserves = v2 price
};
const ADDR_TOPICS = [T.v3Swap, T.aeroV2Swap, T.uniV2Swap, T.algebraSwap, T.v2Sync];

// --exclude <pools file> skips pools already captured under another --out directory.
const readPools = (f) => { const j = JSON.parse(readFileSync(f, "utf8")); return (Array.isArray(j) ? j : j.pools).map((p) => p.pool.toLowerCase()); };
const excluded = new Set(args.exclude ? args.exclude.split(",").flatMap(readPools) : []); // comma-separated files
const pools = readPools(args.pools ?? "data/raw/pools/pools.json").filter((p) => !excluded.has(p));
// Recorded in every chunk header so a reader can tell "no swaps" from "pool not queried".
const poolsHash = createHash("sha256").update([...pools].sort().join("\n")).digest("hex").slice(0, 16);
const addrPools = pools.filter((p) => p.length === 42);
const v4Ids = pools.filter((p) => p.length === 66);
const groups = [];
for (let i = 0; i < addrPools.length; i += ADDRESSES_PER_QUERY) groups.push(addrPools.slice(i, i + ADDRESSES_PER_QUERY));
const v4Groups = [];
for (let i = 0; i < v4Ids.length; i += 100) v4Groups.push(v4Ids.slice(i, i + 100));

class RangeTooBig extends Error {}

async function rpc(method, params, attempt = 0) {
  let body;
  try {
    const res = await fetch(RPC, {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": "prevu-capture/0.1" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: AbortSignal.timeout(120_000),
    });
    body = await res.json();
  } catch (e) {
    if (attempt >= 6) throw e;
    await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
    return rpc(method, params, attempt + 1);
  }
  if (body.error) {
    const msg = body.error.message ?? "";
    const transient = /request limit|rate limit|busy|timeout|internal|node error|broker/i.test(msg);
    if (!transient && /range|too many|response size|limit exceeded|query returned more/i.test(msg)) throw new RangeTooBig(msg);
    if (transient && attempt < 8) {
      await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
      return rpc(method, params, attempt + 1);
    }
    throw new Error(`${method}: ${msg}`);
  }
  return body.result;
}

const hex = (n) => "0x" + n.toString(16);
const word = (data, i) => data.slice(2 + 64 * i, 2 + 64 * (i + 1));
const sint = (w) => {
  const v = BigInt("0x" + w);
  return v >> 255n ? v - (1n << 256n) : v;
};
const uint = (w) => BigInt("0x" + w);

// Exact on-chain values as decimal strings. v2-style and Algebra events keep their raw data for later decoding.
function decode(log) {
  const base = { b: parseInt(log.blockNumber, 16), i: parseInt(log.logIndex, 16) };
  const d = log.data;
  if (log.topics[0] === T.v3Swap) {
    return { ...base, k: "v3", pool: log.address.toLowerCase(), a0: sint(word(d, 0)).toString(), a1: sint(word(d, 1)).toString(),
      sqrtP: uint(word(d, 2)).toString(), liq: uint(word(d, 3)).toString(), tick: Number(sint(word(d, 4))) };
  }
  if (log.topics[0] === T.v4Swap) {
    return { ...base, k: "v4", pool: log.topics[1], a0: sint(word(d, 0)).toString(), a1: sint(word(d, 1)).toString(),
      sqrtP: uint(word(d, 2)).toString(), liq: uint(word(d, 3)).toString(), tick: Number(sint(word(d, 4))), fee: Number(uint(word(d, 5))) };
  }
  return { ...base, k: "raw", pool: log.address.toLowerCase(), t0: log.topics[0], data: d };
}

async function getLogs(from, to) {
  const range = { fromBlock: hex(from), toBlock: hex(to) };
  const results = await Promise.all([
    ...groups.map((g) => rpc("eth_getLogs", [{ address: g, topics: [ADDR_TOPICS], ...range }])),
    ...v4Groups.map((ids) => rpc("eth_getLogs", [{ address: POOL_MANAGER_V4, topics: [T.v4Swap, ids], ...range }])),
  ]);
  return results.flat();
}

async function blockTs(n) {
  return parseInt((await rpc("eth_getBlockByNumber", [hex(n), false])).timestamp, 16);
}

mkdirSync(OUT, { recursive: true });
const head = parseInt(await rpc("eth_blockNumber", []), 16);
const state = existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : {};
let from = Number(args.from ?? state.next ?? head - 8_940_000);
const backfill = state.next !== undefined && from < state.next;
const to = Number(args.to ?? head);
console.error(`pools: ${addrPools.length} by address in ${groups.length} groups, ${v4Ids.length} v4 ids; blocks ${from}..${to}`);

let span = state.span ?? 10_000;
while (from <= to) {
  const end = Math.min(from + span - 1, to);
  let logs;
  try {
    logs = await getLogs(from, end);
  } catch (e) {
    // Retries are exhausted by now; a smaller range is the remaining lever before giving up.
    if (span > 500) { console.error(`shrinking span after: ${e.message}`); span = Math.floor(span / 2); continue; }
    throw e;
  }
  const [ts0, ts1] = await Promise.all([blockTs(from), blockTs(end)]);
  const rows = logs.filter((l) => !l.removed).map(decode).sort((x, y) => x.b - y.b || x.i - y.i);
  const header = { fromBlock: from, toBlock: end, fromTs: ts0, toTs: ts1, rpc: RPC, pools: pools.length, poolsHash, capturedAt: new Date().toISOString(), count: rows.length };
  const body = [JSON.stringify(header), ...rows.map((r) => JSON.stringify(r))].join("\n") + "\n";
  writeFileSync(`${OUT}/${String(from).padStart(9, "0")}.jsonl.gz`, gzipSync(body));
  from = end + 1;
  span = Math.max(500, Math.min(MAX_SPAN, Math.round(span * Math.min(2, Math.max(0.5, TARGET_LOGS / Math.max(rows.length, 1))))));
  // A backfill behind an existing resume point must not move it.
  if (!backfill) writeFileSync(STATE, JSON.stringify({ next: from, span, updatedAt: header.capturedAt, poolsHash }));
  console.log(`${header.fromBlock}-${end} ${new Date(ts0 * 1000).toISOString().slice(0, 16)} ${rows.length} logs, next span ${span}`);
}
console.log("done");
