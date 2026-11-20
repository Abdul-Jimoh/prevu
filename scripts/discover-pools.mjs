// Builds data/raw/pools/pools.json: the DEX pools on Base that trade one of the tokenized stocks.
// Two sources, merged: (1) on-chain factory lookups (authoritative for Slipstream / Uniswap v3 / Aerodrome v2),
// (2) GeckoTerminal, the only practical index of Uniswap v4 pool ids. Any failed or rate-limited response aborts
// the run instead of being written as an empty result. Not exhaustive: the factory scan only pairs each stock with
// USDC/WETH/cbBTC, and GeckoTerminal paging is capped (tokens that hit the cap are listed in `gtTruncated`).
// Usage: node scripts/discover-pools.mjs
import { writeFileSync, mkdirSync } from "node:fs";

const RPC = process.env.RPC_URL ?? "https://mainnet.base.org";
const OUT = "data/raw/pools/pools.json";

export const TOKENS = {
  AAPLc: "0xb200000000000000000000C2e324d24d7eEcd1fb", AMZNc: "0xb200000000000000000000d9192b6B456483C2E8",
  GOOGLc: "0xb2000000000000000000002D0BA3164cc74f58B7", METAc: "0xb2000000000000000000008bC8786B856E61707C",
  MSFTc: "0xB200000000000000000000Ab99cFa739E253872B", MSTRc: "0xb2000000000000000000004884b426556b92883d",
  NVDAc: "0xb20000000000000000000078ee7ce2fE4908108C", SNDKc: "0xb200000000000000000000397293Cb8cda9a10c5",
  SPCXc: "0xb2000000000000000000007b9fcbd005511aCBd5", TSLAc: "0xb2000000000000000000001e800a7f5189430cD0",
};
const QUOTES = {
  USDC: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
  WETH: "0x4200000000000000000000000000000000000006",
  cbBTC: "0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf",
};
const FACTORIES = [
  // getPool(address,address,int24 tickSpacing)
  { dex: "aerodrome-slipstream", address: "0x5e7BB104d84c7CB9B682AaC2F3d509f5F406809A", sig: "0x28af8d0b", params: [1, 10, 50, 100, 200, 2000] },
  { dex: "aerodrome-slipstream-2", address: "0x9CB220581b91b0C83223012FE69688b92aD07a76", sig: "0x28af8d0b", params: [1, 10, 50, 100, 200, 2000] },
  { dex: "aerodrome-slipstream-3", address: "0xf8f2eB4940CFE7d13603DDDD87f123820Fc061Ef", sig: "0x28af8d0b", params: [1, 10, 50, 100, 200, 2000] },
  // getPool(address,address,uint24 fee)
  { dex: "uniswap-v3", address: "0x33128a8fC17869897dcE68Ed026d694621f6FDfD", sig: "0x1698ee82", params: [100, 500, 3000, 10000] },
  // getPool(address,address,bool stable)
  { dex: "aerodrome-v2", address: "0x420DD381b31aEf6683db6B902084cB0FFECe40Da", sig: "0x79bc57d5", params: [0, 1] },
];

const pad = (v) => BigInt.asUintN(256, BigInt(v)).toString(16).padStart(64, "0");
const addrWord = (a) => a.toLowerCase().slice(2).padStart(64, "0");

async function rpcBatch(calls) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(RPC, {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": "prevu-discover/0.1" },
      body: JSON.stringify(calls.map((c, id) => ({ jsonrpc: "2.0", id, method: "eth_call", params: [c, "latest"] }))),
    });
    const body = res.ok ? await res.json() : null;
    if (Array.isArray(body) && body.every((r) => "result" in r)) return body.sort((a, b) => a.id - b.id).map((r) => r.result);
    if (attempt >= 6) throw new Error(`eth_call batch failed: HTTP ${res.status} ${JSON.stringify(body)?.slice(0, 200)}`);
    await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
  }
}

async function onchainPools() {
  const jobs = [];
  for (const [symbol, token] of Object.entries(TOKENS))
    for (const [quote, q] of Object.entries(QUOTES))
      for (const f of FACTORIES)
        for (const p of f.params)
          jobs.push({ symbol, quote, dex: f.dex, param: p, call: { to: f.address, data: f.sig + addrWord(token) + addrWord(q) + pad(p) } });
  const found = [];
  for (let i = 0; i < jobs.length; i += 20) {
    const results = await rpcBatch(jobs.slice(i, i + 20).map((j) => j.call));
    results.forEach((r, k) => {
      if (!/^0x[0-9a-f]{64}$/i.test(r)) throw new Error(`unexpected getPool result ${r} for ${jobs[i + k].dex} ${jobs[i + k].symbol}`);
      const pool = "0x" + r.slice(-40);
      if (!/^0x0+$/.test(pool)) found.push({ ...jobs[i + k], pool: pool.toLowerCase(), call: undefined });
    });
  }
  return found.map(({ symbol, quote, dex, param, pool }) => ({ pool, symbol, name: `${symbol} / ${quote}`, dex, param, source: "factory" }));
}

async function gecko(url) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { headers: { accept: "application/json" } });
    const body = await res.json().catch(() => null);
    if (res.ok && body && Array.isArray(body.data)) return body.data;
    if (attempt >= 6) throw new Error(`GeckoTerminal ${url}: HTTP ${res.status} ${JSON.stringify(body)?.slice(0, 200)}`);
    await new Promise((r) => setTimeout(r, 5000 * (attempt + 1)));
  }
}

const GT_MAX_PAGES = 10; // GeckoTerminal's free API serves at most 10 pages of 20
const gtTruncated = [];
async function geckoPools() {
  const out = [];
  for (const [symbol, token] of Object.entries(TOKENS)) {
    for (let page = 1; page <= GT_MAX_PAGES; page++) {
      const data = await gecko(`https://api.geckoterminal.com/api/v2/networks/base/tokens/${token}/pools?page=${page}`);
      for (const p of data) {
        const a = p.attributes;
        out.push({ pool: a.address.toLowerCase(), symbol, name: a.name, dex: p.relationships.dex.data.id, created: a.pool_created_at,
          tvl: Number(a.reserve_in_usd), vol24: Number(a.volume_usd?.h24 ?? 0), source: "geckoterminal" });
      }
      await new Promise((r) => setTimeout(r, 2500)); // free tier: ~30 calls/min
      if (data.length < 20) break;
      if (page === GT_MAX_PAGES) { gtTruncated.push(symbol); console.error(`warning: ${symbol} hit the GeckoTerminal page cap; more pools may exist`); }
    }
  }
  return out;
}

const [chain, gt] = [await onchainPools(), await geckoPools()];
const byPool = new Map();
for (const p of [...gt, ...chain]) {
  const prev = byPool.get(p.pool);
  byPool.set(p.pool, prev ? { ...prev, ...p, sources: [...new Set([...(prev.sources ?? [prev.source]), p.source])] } : { ...p, sources: [p.source] });
}
const pools = [...byPool.values()].map(({ source, ...p }) => p).sort((a, b) => a.symbol.localeCompare(b.symbol) || a.pool.localeCompare(b.pool));
const missing = Object.keys(TOKENS).filter((s) => !pools.some((p) => p.symbol === s));
if (missing.length) throw new Error(`no pools found for ${missing.join(", ")}`);

mkdirSync("data/raw/pools", { recursive: true });
writeFileSync(OUT, JSON.stringify({ builtAt: new Date().toISOString(), rpc: RPC, gtTruncated, pools }, null, 1));
const per = Object.fromEntries(Object.keys(TOKENS).map((s) => [s, pools.filter((p) => p.symbol === s).length]));
console.log(`${pools.length} pools (${chain.length} from factories, ${gt.length} from GeckoTerminal)`, per);
