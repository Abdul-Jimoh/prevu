// Prevu's weekend estimator.
//
// Each signal is a log return relative to the last official close C:
//   close  0 (the Friday close itself)
//   dex    vetted Base DEX pools, bias-corrected (signals.ts)
//   perp   trade.xyz equity perp, basis-corrected
// BTC was tested as a signal for MSTR (src/analysis/signal-errors.ts) and missed the reopen by more than the Friday
// close at every horizon, so it is left out (USE_BTC).
// They are combined with inverse-variance weights, where each signal's variance is how far it missed past reopens
// at the same horizon, in units of the stock's daily volatility. The band is the combined estimate ± q_h × scale,
// where scale grows with signal disagreement and q_h is the 90th percentile of past normalised misses at that
// horizon (split-conformal), times a regime multiplier when recent weekends moved more than usual. All parameters
// are fitted walk-forward: train() only ever sees weekends that reopened before the one being estimated.
import { HORIZONS_H } from "../backtest/harness.js";
import type { Context, Estimate, Estimator, TrainingCase } from "../backtest/types.js";
import { btcReturn, dailyVol, dexSignal, perpSignal, vetPools, type PoolVet } from "./signals.js";

const USE_BTC = false;
const SIGNALS = ["close", "dex", "perp", "btc"] as const;
type SignalName = (typeof SIGNALS)[number];
type Features = { s: number; x: Partial<Record<SignalName, number>> };

/** Target coverage of the band. */
export const COVERAGE = 0.9;
/** Before enough history exists: equal-ish variances and a wide band. */
const PRIOR_VAR: Record<SignalName, number> = { close: 1, dex: 1, perp: 1, btc: 2 };
const PRIOR_Q = 2.5;
const MIN_TRAIN = 20;
const FALLBACK_VOL = 0.03;

export type PrevuOptions = {
  /** Trading days of official closes used for the stock's volatility. */
  volDays?: number;
  /**
   * Scale bands by how large the last REGIME_WEEKENDS reopen moves were (in volatility units) relative to all
   * earlier ones, so a run of volatile weekends widens the next band. Never narrows below 1.
   */
  regime?: boolean;
  /** Use the finite-sample (split-conformal) quantile ⌈(n+1)·coverage⌉ instead of the plain empirical one. */
  conformal?: boolean;
  /**
   * Calibrate the lower and upper band separately from signed misses (each side at (1 - coverage) / 2), instead of
   * one symmetric multiplier from absolute misses.
   */
  asymmetric?: boolean;
  name?: string;
};
const REGIME_WEEKENDS = 3;

export function createPrevu(opts: PrevuOptions = {}): Estimator & { features(ctx: Context): Features } {
  // Shipped settings, chosen with src/analysis/band-variants.ts (results in PROGRESS / README).
  const volDays = opts.volDays ?? 10;
  opts = { regime: true, conformal: true, ...opts };
  let regimeNow = 1;
  const vetCache = new Map<string, Map<string, PoolVet>>();
  const featCache = new Map<string, Features>();
  let variance: Record<number, Record<SignalName, number>> = {};
  let q: Record<number, number> = {};
  let qLo: Record<number, number> = {};
  let qHi: Record<number, number> = {};
  let beta = 1;

  function features(ctx: Context): Features {
    const key = `${ctx.symbol}|${ctx.window.close}|${ctx.data.asOf}`;
    const hit = featCache.get(key);
    if (hit) return hit;
    const { symbol, window, lastClose, data } = ctx;
    const vk = `${symbol}|${window.close}`;
    if (!vetCache.has(vk)) vetCache.set(vk, vetPools(data, symbol, window.close));
    const x: Features["x"] = { close: 0 };
    const dex = dexSignal(data, symbol, vetCache.get(vk)!, lastClose.price, lastClose.t);
    if (dex) x.dex = dex.x;
    const perp = perpSignal(data, symbol, window.close, lastClose.price);
    if (perp) x.perp = perp.x;
    if (USE_BTC && symbol === "MSTR") {
      const b = btcReturn(data, lastClose.t);
      if (b !== undefined) x.btc = b; // scaled by beta at estimate time
    }
    const f = { s: dailyVol(data, symbol, window.close, volDays) ?? FALLBACK_VOL, x };
    featCache.set(key, f);
    return f;
  }

  function combine(f: Features, h: number) {
    const v = variance[h] ?? PRIOR_VAR;
    let num = 0, den = 0;
    const used: number[] = [];
    for (const k of SIGNALS) {
      let xi = f.x[k];
      if (xi === undefined) continue;
      if (k === "btc") xi *= beta;
      const w = 1 / v[k];
      num += w * xi; den += w;
      if (k !== "close") used.push(xi);
    }
    const mean = num / den;
    // Disagreement between the live signals (not the close), in log units.
    const dis = used.length >= 2 ? Math.sqrt(used.reduce((a, u) => a + (u - mean) ** 2, 0) / used.length) : 0;
    return { mean, scale: Math.sqrt(f.s ** 2 + dis ** 2) };
  }

  return {
    name: opts.name ?? "prevu",
    description: "Prevu: vetted Base DEX pools and the trade.xyz perp, weighted by past accuracy, with a walk-forward 90% band.",
    features,

    train(past: TrainingCase[]) {
      const rows = past.map((p) => {
        const f = features(p.ctx);
        return { h: p.hoursBeforeReopen, f, close: p.ctx.window.close, y: Math.log(p.target / p.ctx.lastClose.price) };
      });
      // MSTR's BTC beta: least squares of the reopen return on the BTC return, shrunk toward 1.
      const m = rows.filter((r) => r.f.x.btc !== undefined && r.h <= 1);
      if (m.length >= 5) {
        const sxy = m.reduce((a, r) => a + r.f.x.btc! * r.y, 0), sxx = m.reduce((a, r) => a + r.f.x.btc! ** 2, 0);
        beta = (sxy + 5e-4 * 1) / (sxx + 5e-4);
      }
      // Regime multiplier for each past window, from the windows before it (and for the next window, from all).
      const byWindow = new Map<number, number[]>();
      for (const r of rows) if (r.h === HORIZONS_H[0]) byWindow.set(r.close, [...(byWindow.get(r.close) ?? []), (r.y / r.f.s) ** 2]);
      const closes = [...byWindow.keys()].sort((a, b) => a - b);
      const regimeAt = new Map<number, number>();
      const regimeOf = (prior: number[]) => {
        if (!opts.regime || prior.length < REGIME_WEEKENDS + 2) return 1;
        const ms = prior.map((c) => byWindow.get(c)!.reduce((a, b) => a + b, 0) / byWindow.get(c)!.length);
        const recent = ms.slice(-REGIME_WEEKENDS), all = ms;
        return Math.max(1, Math.sqrt((recent.reduce((a, b) => a + b, 0) / recent.length) / (all.reduce((a, b) => a + b, 0) / all.length)));
      };
      closes.forEach((c, i) => regimeAt.set(c, regimeOf(closes.slice(0, i))));
      regimeNow = regimeOf(closes);
      variance = {}; q = {}; qLo = {}; qHi = {};
      for (const h of HORIZONS_H) {
        const rs = rows.filter((r) => r.h === h);
        if (rs.length < MIN_TRAIN) continue;
        const v = {} as Record<SignalName, number>;
        for (const k of SIGNALS) {
          const z = rs.filter((r) => r.f.x[k] !== undefined)
            .map((r) => ((r.y - r.f.x[k]! * (k === "btc" ? beta : 1)) / r.f.s) ** 2);
          v[k] = z.length >= 10 ? z.reduce((a, b) => a + b, 0) / z.length : PRIOR_VAR[k];
        }
        variance[h] = v;
        const norm = rs.map((r) => { const c = combine(r.f, h); return Math.abs(r.y - c.mean) / (c.scale * regimeAt.get(r.close)!); })
          .sort((a, b) => a - b);
        const k = opts.conformal ? Math.ceil((norm.length + 1) * COVERAGE) : Math.ceil(COVERAGE * norm.length);
        q[h] = norm[Math.min(norm.length - 1, k - 1)]!;
        // Signed version: the lower band uses the low tail of (y - mean) / scale, the upper band the high tail.
        const signed = rs.map((r) => { const c = combine(r.f, h); return (r.y - c.mean) / (c.scale * regimeAt.get(r.close)!); })
          .sort((a, b) => a - b);
        const tail = (1 - COVERAGE) / 2, n = signed.length;
        const kk = opts.conformal ? Math.ceil((n + 1) * (1 - tail)) : Math.ceil(n * (1 - tail));
        qHi[h] = Math.max(0, signed[Math.min(n - 1, kk - 1)]!);
        qLo[h] = Math.max(0, -signed[Math.max(0, n - kk)]!);
      }
    },

    estimate(ctx: Context): Estimate | undefined {
      const h = Math.round(((ctx.window.reopen - ctx.data.asOf) / 3600) * 100) / 100;
      const f = features(ctx);
      const c = combine(f, h);
      const qh = (q[h] ?? PRIOR_Q) * regimeNow;
      const C = ctx.lastClose.price;
      const [lo, hi] = opts.asymmetric && qLo[h] !== undefined
        ? [qLo[h]! * regimeNow, qHi[h]! * regimeNow] : [qh, qh];
      return { fair: C * Math.exp(c.mean), lower: C * Math.exp(c.mean - lo * c.scale), upper: C * Math.exp(c.mean + hi * c.scale) };
    },
  };
}
