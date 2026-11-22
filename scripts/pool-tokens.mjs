// Records each pool's two tokens, their decimals and symbols in data/raw/pools/pool-tokens.json, so swap events
// (which carry only raw amounts and a sqrt price of token1 per token0) can be turned into a stock price.
// Contract pools: token0()/token1() read on-chain. Uniswap v4 pools: the PoolManager's Swap event names only the pool
// id, so the two currencies come from GeckoTerminal and are put in v4's canonical order (lower address first).
// Usage: node scripts/pool-tokens.mjs
import { readFileSync, writeFileSync } from "node:fs";

const RPC = process.env.RPC_URL ?? "https://mainnet.base.org";
const OUT = "data/raw/pools/pool-tokens.json";
const NATIVE = "0x0000000000000000000000000000000000000000";
const pools = [
  ...JSON.parse(readFileSync("data/raw/pools/pools.json", "utf8")).pools,
  ...JSON.parse(readFileSync("data/raw/pools/pools.v1.json", "utf8")),
];
const unique = [...new Map(pools.map((p) => [p.pool.toLowerCase(), p])).values()];

async function rpcBatch(calls) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(RPC, {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": "prevu-pool-tokens/0.1" },
      body: JSON.stringify(calls.map((c, id) => ({ jsonrpc: "2.0", id, method: "eth_call", params: [c, "latest"] }))),
    }).catch((e) => ({ ok: false, status: e.message }));
    const body = res.ok ? await res.json().catch(() => null) : null;
    if (Array.isArray(body) && body.every((r) => "result" in r || r.error?.code === 3 || /revert/i.test(r.error?.message ?? "")))
      return body.sort((a, b) => a.id - b.id).map((r) => r.result ?? null);
    if (attempt >= 6) throw new Error(`eth_call batch failed: HTTP ${res.status} ${JSON.stringify(body)?.slice(0, 200)}`);
    await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
  }
}

async function gecko(url) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { headers: { accept: "application/json" } });
    const body = await res.json().catch(() => null);
    if (res.ok && body && Array.isArray(body.data)) return body;
    if (attempt >= 6) throw new Error(`GeckoTerminal ${url}: HTTP ${res.status} ${JSON.stringify(body)?.slice(0, 200)}`);
    await new Promise((r) => setTimeout(r, 5000 * (attempt + 1)));
  }
}

const out = {};
// Contract pools.
const addrPools = unique.filter((p) => p.pool.length === 42).map((p) => p.pool.toLowerCase());
for (let i = 0; i < addrPools.length; i += 10) {
  const slice = addrPools.slice(i, i + 10);
  const res = await rpcBatch(slice.flatMap((a) => [{ to: a, data: "0x0dfe1681" }, { to: a, data: "0xd21220a7" }]));
  slice.forEach((a, k) => {
    const [t0, t1] = [res[2 * k], res[2 * k + 1]];
    if (!t0 || !t1 || t0.length !== 66 || t1.length !== 66) throw new Error(`${a}: token0/token1 unreadable`);
    out[a] = { token0: "0x" + t0.slice(-40), token1: "0x" + t1.slice(-40), tokensFrom: "chain" };
  });
}
// Uniswap v4 pool ids.
const v4 = unique.filter((p) => p.pool.length === 66).map((p) => p.pool.toLowerCase());
const gtTokens = {};
for (let i = 0; i < v4.length; i += 30) {
  const ids = v4.slice(i, i + 30);
  const body = await gecko(`https://api.geckoterminal.com/api/v2/networks/base/pools/multi/${ids.join(",")}?include=base_token,quote_token`);
  for (const t of body.included ?? []) gtTokens[t.attributes.address.toLowerCase()] = { symbol: t.attributes.symbol, decimals: t.attributes.decimals };
  for (const d of body.data) {
    const addr = (rel) => d.relationships[rel].data.id.replace(/^base_/, "").toLowerCase();
    // GeckoTerminal names native ETH by the 0xeeee… placeholder; v4 uses address zero.
    const norm = (a) => (a === "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee" ? NATIVE : a);
    const [a, b] = [norm(addr("base_token")), norm(addr("quote_token"))].sort((x, y) => (BigInt(x) < BigInt(y) ? -1 : 1));
    out[d.attributes.address.toLowerCase()] = { token0: a, token1: b, tokensFrom: "geckoterminal", dex: d.relationships.dex.data.id };
  }
  await new Promise((r) => setTimeout(r, 2500));
}
const missing = unique.map((p) => p.pool.toLowerCase()).filter((p) => !out[p]);
if (missing.length) console.error(`warning: no token data for ${missing.length} pools: ${missing.slice(0, 5).join(", ")}…`);

// Decimals and symbols for every token seen.
const tokens = [...new Set(Object.values(out).flatMap((p) => [p.token0, p.token1]))].filter((t) => t !== NATIVE);
const meta = { [NATIVE]: { symbol: "ETH", decimals: 18 } };
for (let i = 0; i < tokens.length; i += 10) {
  const slice = tokens.slice(i, i + 10);
  const res = await rpcBatch(slice.flatMap((t) => [{ to: t, data: "0x313ce567" }, { to: t, data: "0x95d89b41" }]));
  slice.forEach((t, k) => {
    const dec = res[2 * k] ? Number(BigInt(res[2 * k])) : gtTokens[t]?.decimals;
    if (dec === undefined || dec === null) throw new Error(`${t}: decimals unreadable`);
    let symbol = gtTokens[t]?.symbol;
    const s = res[2 * k + 1];
    if (!symbol && s && s.length >= 194) symbol = Buffer.from(s.slice(130, 130 + 2 * Number(BigInt("0x" + s.slice(66, 130)))), "hex").toString("utf8");
    meta[t] = { symbol: symbol ?? "?", decimals: dec };
  });
}
for (const p of Object.values(out)) {
  Object.assign(p, { dec0: meta[p.token0].decimals, dec1: meta[p.token1].decimals, sym0: meta[p.token0].symbol, sym1: meta[p.token1].symbol });
}
writeFileSync(OUT, JSON.stringify({ builtAt: new Date().toISOString(), rpc: RPC, pools: out }, null, 1));
console.log(`${Object.keys(out).length} pools, ${tokens.length + 1} tokens → ${OUT}`);
