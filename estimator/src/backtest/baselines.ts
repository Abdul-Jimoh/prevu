// Reference estimators. "friday-close" is what a lender reading the official feed sees all weekend; the other two
// are single-signal diagnostics showing what each 24/7 market alone would have said. Phase 2's model is measured
// against all three.
import type { Estimator } from "./types.js";

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]!; };
const point = (fair: number) => ({ fair, lower: fair, upper: fair });

export const fridayClose: Estimator = {
  name: "friday-close",
  description: "The last official round before the close, held all weekend (what the feed shows).",
  estimate: ({ lastClose }) => point(lastClose.price),
};

/** Median USD price of the stock's USDC-pool swaps in the last 30 minutes (needs 3 swaps), else the last 6 hours. */
export const dexLast: Estimator = {
  name: "dex-last",
  description: "Diagnostic: median price of recent Base DEX swaps against USDC.",
  estimate: ({ symbol, data }) => {
    for (const lookback of [1800, 6 * 3600]) {
      const prices = data.dex(symbol, data.asOf - lookback).filter((t) => t.quote === "USD" && t.stock > 0).map((t) => t.usd!);
      if (prices.length >= 3) return point(median(prices));
    }
    return undefined;
  },
};

/** The last trade.xyz perp candle close, if one closed in the last hour. */
export const perpLast: Estimator = {
  name: "perp-last",
  description: "Diagnostic: the last trade.xyz (Hyperliquid) equity perp price.",
  estimate: ({ symbol, data }) => {
    const c = data.perp(symbol, data.asOf - 3600).at(-1);
    return c ? point(c.close) : undefined;
  },
};
