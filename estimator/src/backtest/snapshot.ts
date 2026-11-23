import { loadDexTrades, type DexTrade } from "../data/dex.js";
import { loadFeed, type Round } from "../data/feeds.js";
import { loadCandlesMerged, type Candle } from "../data/hl.js";
import { SYMBOLS, type Symbol } from "../data/paths.js";
import type { Series } from "../data/series.js";
import { UsdConverter } from "../data/usd.js";

/** Every recorded source, loaded once. */
export class Sources {
  readonly feeds: Record<Symbol, Series<Round>>;
  readonly dex: Record<Symbol, Series<DexTrade>>;
  readonly perps: Record<Symbol, Series<Candle>>;
  readonly usd: UsdConverter;
  readonly btc: Series<Candle>;
  constructor() {
    this.feeds = Object.fromEntries(SYMBOLS.map((s) => [s, loadFeed(s)])) as Record<Symbol, Series<Round>>;
    this.dex = loadDexTrades();
    this.perps = Object.fromEntries(SYMBOLS.map((s) => [s, loadCandlesMerged(`xyz:${s}`)])) as Record<Symbol, Series<Candle>>;
    this.usd = new UsdConverter();
    this.btc = loadCandlesMerged("BTC");
  }
}

/**
 * The sources as they stood at `asOf`. Every accessor returns only data timestamped strictly before asOf
 * (candles by their close time), so an estimator cannot see the future. test/snapshot.test.ts and test/harness.test.ts check this.
 */
export class Snapshot {
  constructor(private readonly src: Sources, readonly asOf: number) {}

  /** Official rounds with from <= t < asOf. */
  feedRounds(symbol: Symbol, from: number): Round[] {
    return this.src.feeds[symbol].between(from, this.asOf);
  }
  /** The last official round before asOf. */
  feedLast(symbol: Symbol): Round | undefined {
    return this.src.feeds[symbol].lastBefore(this.asOf);
  }
  /** DEX trades with from <= t < asOf, with their USD price (undefined when the quote asset can't be converted). */
  dex(symbol: Symbol, from: number): (DexTrade & { usd: number | undefined })[] {
    return this.src.dex[symbol].between(from, this.asOf).map((tr) => ({ ...tr, usd: this.src.usd.usdPrice(tr) }));
  }
  /** trade.xyz perp candles that closed in [from, asOf). */
  perp(symbol: Symbol, from: number): Candle[] {
    return this.src.perps[symbol].between(from, this.asOf);
  }
  /** Hyperliquid BTC perp candles that closed in [from, asOf). */
  btc(from: number): Candle[] {
    return this.src.btc.between(from, this.asOf);
  }
}
