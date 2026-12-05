// Stock prices from Base DEX swaps (data/raw/swaps*/, written by scripts/capture-dex-swaps.mjs).
// A pool counts only when the other token can be priced in USD: USDC (taken as $1), WETH or native ETH, and cbBTC.
// Memecoin and wrapped-stock pairs are skipped. Prices come from the pool's state after each event:
//  - Uniswap v3 / Slipstream / Uniswap v4 / Algebra swaps: sqrtPriceX96 (token1 per token0, raw units)
//  - Aerodrome v2 Sync: reserves (constant-product pools only; Aerodrome stable pools are skipped)
// Uniswap v2 Swap events carry no post-trade price and no Sync was captured for them, so they are skipped.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";
import { DERIVED, RAW, SYMBOLS, TOKENS, type Symbol } from "./paths.js";
import { blockTime } from "./time.js";
import { Series } from "./series.js";

export type Quote = "USD" | "ETH" | "BTC";
/** One pool event. `price` is quote units per stock token; `stock` is the stock amount traded (0 for Sync). */
export type DexTrade = { t: number; block: number; i: number; pool: string; quote: Quote; price: number; stock: number };

const QUOTES: Record<string, Quote> = {
  "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913": "USD", // USDC
  "0x4200000000000000000000000000000000000006": "ETH", // WETH
  "0x0000000000000000000000000000000000000000": "ETH", // native ETH (Uniswap v4)
  "0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf": "BTC", // cbBTC
};
const TOPIC = {
  algebraSwap: "0x121cb44ee54098b1a04743c487e7460d8dd429b27f88b1f4d4767396e1a59f79",
  aeroSync: "0xcf2aa50876cdfbb541206f89af0ee78d44a2abf8d328e37fa4917f982149848a",
};
const Q96 = 2 ** 96;

type PoolInfo = { symbol: Symbol; quote: Quote; stockIs0: boolean; dec0: number; dec1: number };

/** Pools that pair a stock with a USD-convertible token, keyed by pool address or v4 id. */
export function pricedPools(): Map<string, PoolInfo> {
  const meta = JSON.parse(readFileSync(join(RAW, "pools/pool-tokens.json"), "utf8")).pools as Record<
    string, { token0: string; token1: string; dec0: number; dec1: number }>;
  const stable = new Set(
    JSON.parse(readFileSync(join(RAW, "pools/pools.json"), "utf8")).pools
      .filter((p: { dex: string; param?: number }) => p.dex === "aerodrome-v2" && p.param === 1)
      .map((p: { pool: string }) => p.pool),
  );
  const bySymbol = new Map(SYMBOLS.map((s) => [TOKENS[s], s]));
  const out = new Map<string, PoolInfo>();
  for (const [pool, m] of Object.entries(meta)) {
    if (stable.has(pool)) continue;
    const s0 = bySymbol.get(m.token0), s1 = bySymbol.get(m.token1);
    if (s0 && QUOTES[m.token1]) out.set(pool, { symbol: s0, quote: QUOTES[m.token1]!, stockIs0: true, dec0: m.dec0, dec1: m.dec1 });
    else if (s1 && QUOTES[m.token0]) out.set(pool, { symbol: s1, quote: QUOTES[m.token0]!, stockIs0: false, dec0: m.dec0, dec1: m.dec1 });
  }
  return out;
}

/** Quote units per stock token from a sqrtPriceX96 (token1 per token0 in raw units). */
export function priceFromSqrt(sqrtP: string | bigint, info: Pick<PoolInfo, "stockIs0" | "dec0" | "dec1">): number {
  const p1per0 = (Number(sqrtP) / Q96) ** 2 * 10 ** (info.dec0 - info.dec1);
  return info.stockIs0 ? p1per0 : 1 / p1per0;
}

const word = (data: string, i: number) => BigInt("0x" + data.slice(2 + 64 * i, 66 + 64 * i));
const signed = (v: bigint) => (v >> 255n ? v - (1n << 256n) : v);

type Row = { b: number; i: number; k: "v3" | "v4" | "raw"; pool: string; a0?: string; a1?: string; sqrtP?: string; t0?: string; data?: string };

function toTrade(r: Row, info: PoolInfo): DexTrade | undefined {
  const base = { t: blockTime(r.b), block: r.b, i: r.i, pool: r.pool, quote: info.quote };
  const stockDec = info.stockIs0 ? info.dec0 : info.dec1;
  if (r.k === "v3" || r.k === "v4") {
    const stock = Math.abs(Number(info.stockIs0 ? r.a0 : r.a1)) / 10 ** stockDec;
    return { ...base, price: priceFromSqrt(r.sqrtP!, info), stock };
  }
  if (r.t0 === TOPIC.algebraSwap) {
    const d = r.data!;
    const stock = Math.abs(Number(signed(word(d, info.stockIs0 ? 0 : 1)))) / 10 ** stockDec;
    return { ...base, price: priceFromSqrt(word(d, 2), info), stock };
  }
  if (r.t0 === TOPIC.aeroSync) {
    const [r0, r1] = [Number(word(r.data!, 0)) / 10 ** info.dec0, Number(word(r.data!, 1)) / 10 ** info.dec1];
    if (r0 === 0 || r1 === 0) return undefined;
    return { ...base, price: info.stockIs0 ? r1 / r0 : r0 / r1, stock: 0 };
  }
  return undefined;
}

function chunkFiles(): string[] {
  return readdirSync(RAW).filter((d) => d.startsWith("swaps")).sort()
    .flatMap((d) => readdirSync(join(RAW, d)).filter((f) => f.endsWith(".jsonl.gz")).sort().map((f) => join(RAW, d, f)));
}

/**
 * Deletes every trade cache in `dexDir` except `keep`, so a new sealed set (or an older cache layout) doesn't leave
 * a ~170 MB copy behind and fill the disk.
 */
export function pruneTradeCaches(dexDir: string, keep: string) {
  for (const d of readdirSync(dexDir)) if (/^(trades-|sealed-|chunks$)/.test(d) && d !== keep) rmSync(join(dexDir, d), { recursive: true, force: true });
}

/**
 * All priced trades per stock, ordered by time. Captures only ever append to the newest chunk in each swaps folder,
 * so the older ("sealed") chunks are parsed once into data/derived/dex/sealed-<key>/, keyed by their paths and sizes,
 * the pool lists and this file's source, and only the newest chunk per folder is parsed on each call. (Re-parsing
 * every chunk on every publisher run needed more memory and time than the server has.)
 */
export function loadDexTrades(): Record<Symbol, Series<DexTrade>> {
  const files = chunkFiles();
  const newest = new Set([...new Map(files.map((f) => [dirname(f), f])).values()]);
  const sealed = files.filter((f) => !newest.has(f));
  const key = createHash("sha256").update(sealed.map((f) => `${f.slice(RAW.length)}:${statSync(f).size}`).join("\n"))
    .update(readFileSync(join(RAW, "pools/pool-tokens.json"))).update(readFileSync(join(RAW, "pools/pools.json")))
    .update(readFileSync(fileURLToPath(import.meta.url))).digest("hex").slice(0, 16);
  let pools: ReturnType<typeof pricedPools> | undefined;
  const parse = (fs: string[], into: Record<string, DexTrade[]>) => {
    pools ??= pricedPools();
    for (const f of fs) {
      const lines = gunzipSync(readFileSync(f)).toString().split("\n");
      for (let n = 1; n < lines.length; n++) {
        const line = lines[n];
        if (!line) continue;
        const r = JSON.parse(line) as Row;
        const info = pools.get(r.pool);
        if (!info) continue;
        const tr = toTrade(r, info);
        if (tr && Number.isFinite(tr.price) && tr.price > 0) into[info.symbol]!.push(tr);
      }
    }
  };
  // One file per stock: a single JSON string for every trade could exceed V8's maximum string length.
  const dir = join(DERIVED, "dex", `sealed-${key}`);
  let bySymbol: Record<string, DexTrade[]>;
  if (SYMBOLS.every((s) => existsSync(join(dir, `${s}.json.gz`)))) {
    bySymbol = Object.fromEntries(SYMBOLS.map((s) => [s, JSON.parse(gunzipSync(readFileSync(join(dir, `${s}.json.gz`))).toString())]));
  } else {
    bySymbol = Object.fromEntries(SYMBOLS.map((s) => [s, []]));
    parse(sealed, bySymbol);
    mkdirSync(dir, { recursive: true });
    for (const s of SYMBOLS) writeFileSync(join(dir, `${s}.json.gz`), gzipSync(JSON.stringify(bySymbol[s])));
    pruneTradeCaches(join(DERIVED, "dex"), `sealed-${key}`);
  }
  parse([...newest], bySymbol);
  for (const s of SYMBOLS) bySymbol[s]!.sort((a, b) => a.block - b.block || a.i - b.i);
  return Object.fromEntries(SYMBOLS.map((s) => [s, new Series(bySymbol[s]!)])) as Record<Symbol, Series<DexTrade>>;
}
