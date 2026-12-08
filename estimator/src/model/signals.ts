// Weekend signals, each expressed as a log return relative to the last official close.
// Every signal reads only the Snapshot, so it sees nothing after the estimate time.
import type { Snapshot } from "../backtest/snapshot.js";
import { CALENDAR_END, closedLookup } from "../data/calendar.js";
import type { Symbol } from "../data/paths.js";
import type { Candle } from "../data/hl.js";

const DAY = 86400;
/** How far back, before the close, a pool's or perp's open-market agreement with the feed is measured. */
const VET_DAYS = 7;
// Every closure from the first data to the end of calendar.ts (closedLookup reaches a week past `to`, so stop short).
export const isClosed = closedLookup(Date.UTC(2026, 6, 1) / 1000, Date.parse(`${CALENDAR_END}T00:00:00Z`) / 1000 - 8 * DAY);

export const median = (xs: number[]) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

/** Median of values weighted by w (w > 0). */
export function weightedMedian(values: number[], weights: number[]): number {
  const idx = values.map((_, i) => i).sort((a, b) => values[a]! - values[b]!);
  const total = weights.reduce((a, b) => a + b, 0);
  let acc = 0;
  for (const i of idx) { acc += weights[i]!; if (acc >= total / 2) return values[i]!; }
  return NaN;
}

export type PoolVet = { pool: string; n: number; biasLog: number; mad: number; volume: number };

/**
 * Scores each pool on how closely it tracked the official feed while the market was open in the VET_DAYS before
 * `close`. Pools that sat far from the feed (stale, manipulated or mispriced pairs) are dropped; the rest keep
 * their typical offset so it can be removed on the weekend.
 */
export function vetPools(snap: Snapshot, symbol: Symbol, close: number): Map<string, PoolVet> {
  const from = close - VET_DAYS * DAY;
  const rounds = snap.feedRounds(symbol, from - DAY);
  const trades = snap.dex(symbol, from).filter((t) => t.t < close && t.stock > 0 && t.usd !== undefined && !isClosed(t.t));
  const byPool = new Map<string, { d: number[]; vol: number }>();
  let ri = 0;
  for (const t of trades) {
    while (ri + 1 < rounds.length && rounds[ri + 1]!.t < t.t) ri++;
    const r = rounds[ri];
    if (!r || r.t >= t.t) continue;
    const e = byPool.get(t.pool) ?? { d: [], vol: 0 };
    e.d.push(Math.log(t.usd! / r.price));
    e.vol += t.stock * r.price;
    byPool.set(t.pool, e);
  }
  const out = new Map<string, PoolVet>();
  for (const [pool, { d, vol }] of byPool) {
    if (d.length < 20) continue;
    const m = median(d);
    const mad = median(d.map((x) => Math.abs(x - m)));
    // The feed itself is only accurate to its 0.5% deviation threshold, so tolerances sit around that.
    if (Math.abs(m) > 0.003 || mad > 0.006) continue;
    out.set(pool, { pool, n: d.length, biasLog: m, mad, volume: vol });
  }
  return out;
}

export type Signal = { x: number; ageSec: number; n: number };

/**
 * DEX: volume-weighted median of bias-corrected log prices from vetted pools over the last hour (or the last six
 * hours when the last hour has fewer than five swaps), relative to the last official close.
 */
export function dexSignal(snap: Snapshot, symbol: Symbol, pools: Map<string, PoolVet>, closePrice: number, since: number): Signal | undefined {
  if (!pools.size) return undefined;
  for (const lookback of [3600, 6 * 3600]) {
    const from = Math.max(since, snap.asOf - lookback);
    const ts = snap.dex(symbol, from).filter((t) => t.stock > 0 && t.usd !== undefined && pools.has(t.pool));
    if (ts.length < (lookback === 3600 ? 5 : 3)) continue;
    const x = ts.map((t) => Math.log(t.usd! / closePrice) - pools.get(t.pool)!.biasLog);
    const w = ts.map((t) => Math.max(t.stock * closePrice, 1));
    return { x: weightedMedian(x, w), ageSec: snap.asOf - ts.at(-1)!.t, n: ts.length };
  }
  return undefined;
}

/**
 * Perp: the last trade.xyz candle close, corrected by the perp's median basis to the feed over the open-market
 * hours in the two days before the close. The perp is dropped for the window unless it tracked the feed one-for-one
 * there: e.g. xyz:SNDK's price fell from 753.69 to 91.95 at 2026-11-20 01:00 UTC while the feed stayed near 650.
 */
export const PERP_MAX_BASIS = 0.05;
export const PERP_MAX_BASIS_MAD = 0.01;
export function perpSignal(snap: Snapshot, symbol: Symbol, close: number, closePrice: number): Signal | undefined {
  const last = snap.perp(symbol, snap.asOf - 3600).at(-1);
  if (!last) return undefined;
  const candles = snap.perp(symbol, close - 2 * DAY);
  const rounds = snap.feedRounds(symbol, close - 3 * DAY);
  const basis: number[] = [];
  let ri = 0;
  for (const c of candles) {
    if (c.t >= close || isClosed(c.t - 1)) continue;
    while (ri + 1 < rounds.length && rounds[ri + 1]!.t < c.t) ri++;
    const r = rounds[ri];
    if (r && r.t < c.t) basis.push(Math.log(c.close / r.price));
  }
  if (basis.length < 10) return undefined;
  const b = median(basis);
  const mad = median(basis.map((x) => Math.abs(x - b)));
  if (Math.abs(b) > PERP_MAX_BASIS || mad > PERP_MAX_BASIS_MAD) return undefined;
  return { x: Math.log(last.close / closePrice) - b, ageSec: snap.asOf - last.t, n: basis.length };
}

/** BTC: log return of the Hyperliquid BTC perp since the window's close. Only used for MSTR. */
export function btcReturn(snap: Snapshot, close: number): number | undefined {
  const cs: Candle[] = snap.btc(close - 2 * 3600);
  const atClose = [...cs].reverse().find((c) => c.t <= close);
  const last = cs.at(-1);
  if (!atClose || !last || snap.asOf - last.t > 3600) return undefined;
  return Math.log(last.close / atClose.close);
}

/** Daily log-return volatility from official closes (last round before 16:00 ET is approximated by 21:00 UTC). */
export function dailyVol(snap: Snapshot, symbol: Symbol, close: number, days = 30): number | undefined {
  const rounds = snap.feedRounds(symbol, close - days * 1.5 * DAY);
  if (rounds.length < 10) return undefined;
  const closes: number[] = [];
  let ri = 0;
  for (let d = close - days * 1.5 * DAY; d < close; d += DAY) {
    const at = Math.floor(d / DAY) * DAY + 21 * 3600;
    if (isClosed(at) || at >= close) continue;
    while (ri + 1 < rounds.length && rounds[ri + 1]!.t < at) ri++;
    if (rounds[ri] && rounds[ri]!.t < at) closes.push(rounds[ri]!.price);
  }
  const rets = closes.slice(1).map((p, i) => Math.log(p / closes[i]!));
  if (rets.length < 8) return undefined;
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  return Math.sqrt(rets.reduce((a, b) => a + (b - mean) ** 2, 0) / (rets.length - 1));
}
