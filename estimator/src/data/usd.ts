import type { DexTrade, Quote } from "./dex.js";
import { loadCandlesMerged, type Candle } from "./hl.js";
import type { Series } from "./series.js";

/**
 * Converts DEX prices to USD at the trade's time. USDC is taken as $1. ETH and BTC use the last Hyperliquid
 * BTC/ETH perp candle that closed before the trade; with 1-minute candles that lag is under a minute.
 */
export class UsdConverter {
  private readonly rates: Record<Exclude<Quote, "USD">, Series<Candle>>;
  constructor() {
    this.rates = { ETH: loadCandlesMerged("ETH"), BTC: loadCandlesMerged("BTC") };
  }
  /** USD per unit of the quote asset at time t, or undefined if no rate is known within maxAge seconds. */
  rate(quote: Quote, t: number, maxAge = 3600): number | undefined {
    if (quote === "USD") return 1;
    const c = this.rates[quote].lastBefore(t);
    return c && t - c.t <= maxAge ? c.close : undefined;
  }
  usdPrice(tr: DexTrade): number | undefined {
    const r = this.rate(tr.quote, tr.t);
    return r === undefined ? undefined : tr.price * r;
  }
}
