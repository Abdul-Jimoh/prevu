import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { RAW } from "./paths.js";
import { Series } from "./series.js";

/**
 * A Hyperliquid candle, keyed by its close time so that `lastBefore(t)` returns only candles that had finished
 * by t (no look-ahead). Prices are USD (USDC-margined perps).
 */
export type Candle = { t: number; open: number; close: number; high: number; low: number; volume: number; interval: string };

const INTERVALS = { "1m": 60, "5m": 300, "15m": 900, "1h": 3600 } as const;
export type Interval = keyof typeof INTERVALS;

/** Candles for one coin ("xyz:NVDA", "BTC", "ETH") at one interval, from data/raw/hl. */
export function loadCandles(coin: string, interval: Interval): Series<Candle> {
  const file = join(RAW, "hl", `${coin.replace(":", "_")}_${interval}.json`);
  if (!existsSync(file)) return new Series([]);
  const j = JSON.parse(readFileSync(file, "utf8"));
  const step = INTERVALS[interval];
  const rows: Candle[] = j.candles.map((c: { t: number; o: string; c: string; h: string; l: string; v: string }) => ({
    t: c.t / 1000 + step, open: +c.o, close: +c.c, high: +c.h, low: +c.l, volume: +c.v, interval,
  }));
  return new Series(rows);
}

/**
 * The finest-grained history available: 1m where it exists, else 5m, 15m, 1h. Each coarser interval only fills the
 * time before the finer one starts, because the API keeps ~5000 candles per interval.
 */
export function loadCandlesMerged(coin: string): Series<Candle> {
  const order: Interval[] = ["1m", "5m", "15m", "1h"];
  const out: Candle[] = [];
  let before = Infinity;
  for (const iv of order) {
    const rows = loadCandles(coin, iv).rows.filter((c) => c.t <= before);
    if (rows.length) { out.unshift(...rows); before = rows[0]!.t - INTERVALS[iv]; }
  }
  return new Series(out);
}
