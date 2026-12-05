// Prevu's weekend estimator.
//
// Each signal is a log return relative to the last official close C:
//   close  0 (the Friday close itself)
//   dex    vetted Base DEX pools, bias-corrected (signals.ts)
//   perp   trade.xyz equity perp, basis-corrected
//   btc    beta × BTC return since C (MSTR only, option `btc`; see src/analysis/band-variants.ts)
// They are combined with inverse-variance weights, where each signal's variance is how far it missed past reopens
// at the same horizon, in units of the stock's daily volatility. The band is the combined estimate ± q_h × scale,
// where scale grows with signal disagreement and q_h is the 90th percentile of past normalised misses at that
// horizon, times a regime multiplier when recent weekends moved more than usual. q_h is an empirical quantile on the
// same past windows the weights were fitted on (with a finite-sample rank correction), not a held-out conformal
// split. All parameters are fitted walk-forward: train() only ever sees weekends that reopened before the one being
// estimated. Estimates between trained horizons use the nearest horizon (in log hours).
import { HORIZONS_H } from "../backtest/harness.js";
import type { Context, Estimate, Estimator, TrainingCase } from "../backtest/types.js";
import { btcReturn, dailyVol, dexSignal, perpSignal, vetPools, type PoolVet } from "./signals.js";

const SIGNALS = ["close", "dex", "perp", "btc"] as const;
type SignalName = (typeof SIGNALS)[number];
type Features = { s: number; x: Partial<Record<SignalName, number>> };

/** Target coverage of the band. */
export const COVERAGE = 0.9;
/** Before enough history exists: equal-ish variances and a wide band. */
const PRIOR_VAR: Record<SignalName, number> = { close: 1, dex: 1, perp: 1, btc: 2 };
const PRIOR_Q = 2.5;
const MIN_TRAIN = 20;
/** Trained quantiles need this many past windows: a couple of same-direction weekends otherwise collapse one side. */
const MIN_TRAIN_WINDOWS = 4;
/** Neither side of an asymmetric band may be narrower than this share of the symmetric one. */
const MIN_SIDE_RATIO = 0.5;
const FALLBACK_VOL = 0.03;

export type PrevuOptions = {
  /** Trading days of official closes used for the stock's volatility. */
  volDays?: number;
  /**
   * Scale bands by how large the last REGIME_WEEKENDS reopen moves were (in volatility units) relative to all
   * earlier ones, so a run of volatile weekends widens the next band. Never narrows below 1.
   */
  regime?: boolean;
  /** Take the ⌈(n+1)·coverage⌉-th smallest miss instead of the ⌈n·coverage⌉-th (slightly wider for small n). */
  finiteSample?: boolean;
  /** Add beta × BTC return as a signal for MSTR. */
  btc?: boolean;
  /**
   * Calibrate the lower and upper band separately from signed misses (each side at (1 - coverage) / 2), instead of
   * one symmetric multiplier from absolute misses.
   */
  asymmetric?: boolean;
  /**
   * Count the Friday close in the disagreement term, so the band widens when the live sources move away from the
   * close, not only when they disagree with each other (one live source showing a crash widens the band).
   */
  closeDisagreement?: boolean;
  /** Never let the lower band sit above the lowest live signal: the safe value is at most what the stock trades at. */
  liveFloor?: boolean;
  name?: string;
};
const REGIME_WEEKENDS = 3;

/**
 * The settings Prevu ships with: band-variants.ts's selection rule (a near-tie; see the disclosure there), plus the
 * live floor, a stress guard added 2026-11-30 after an outside review (see band-variants.ts).
 */
export const SHIPPED: Required<Omit<PrevuOptions, "name">> = {
  volDays: 10, regime: true, finiteSample: true, asymmetric: true, btc: false, closeDisagreement: false, liveFloor: true,
};

/** The trained horizon nearest to h hours before the reopen, in log hours. */
export function nearestHorizon(h: number): number {
  const lh = Math.log(Math.max(h, 0.01));
  return HORIZONS_H.reduce((best, x) => (Math.abs(Math.log(x) - lh) < Math.abs(Math.log(best) - lh) ? x : best), HORIZONS_H[0] as number);
}

/** Everything train() learns: enough to rebuild a trained model without the training data. */
export type PrevuState = {
  variance: Record<number, Record<SignalName, number>>; q: Record<number, number>; qLo: Record<number, number>;
  qHi: Record<number, number>; beta: number; regimeNow: number;
};

export function createPrevu(opts: PrevuOptions = {}): Estimator & {
  features(ctx: Context): Features; state(): PrevuState; load(s: PrevuState): void;
} {
  // Shipped settings: SHIPPED below, chosen by src/analysis/band-variants.ts on the selection windows only.
  opts = { ...SHIPPED, ...Object.fromEntries(Object.entries(opts).filter(([, v]) => v !== undefined)) };
  const volDays = opts.volDays!;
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
    if (opts.btc && symbol === "MSTR") {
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
    const live: number[] = [];
    for (const k of SIGNALS) {
      let xi = f.x[k];
      if (xi === undefined) continue;
      if (k === "btc") xi *= beta;
      const w = 1 / v[k];
      num += w * xi; den += w;
      if (k !== "close") live.push(xi);
      if (k !== "close" || opts.closeDisagreement) used.push(xi);
    }
    const mean = num / den;
    // Disagreement between the signals around the combined estimate, in log units: the live signals only, or (option
    // closeDisagreement) the live signals and the close.
    const dis = used.length >= 2 ? Math.sqrt(used.reduce((a, u) => a + (u - mean) ** 2, 0) / used.length) : 0;
    return { mean, scale: Math.sqrt(f.s ** 2 + dis ** 2), minLive: live.length ? Math.min(...live) : undefined };
  }

  return {
    state: () => ({ variance, q, qLo, qHi, beta, regimeNow }),
    load(s: PrevuState) {
      // JSON turns numeric keys into strings; the lookups below use numbers, which JS coerces, so this is exact.
      ({ variance, q, qLo, qHi, beta, regimeNow } = s);
    },
    name: opts.name ?? "prevu",
    description: "Prevu: vetted Base DEX pools and the trade.xyz perp, weighted by past accuracy, with a walk-forward band targeting 90% coverage.",
    features,

    train(past: TrainingCase[]) {
      const rows = past.map((p) => {
        const f = features(p.ctx);
        return { h: nearestHorizon(p.hoursBeforeReopen), f, close: p.ctx.window.close, symbol: p.ctx.symbol, y: Math.log(p.target / p.ctx.lastClose.price) };
      });
      // MSTR's BTC beta: least squares of the reopen return on the BTC return, shrunk toward 1.
      const m = rows.filter((r) => r.f.x.btc !== undefined && r.h <= 1);
      if (m.length >= 5) {
        const sxy = m.reduce((a, r) => a + r.f.x.btc! * r.y, 0), sxx = m.reduce((a, r) => a + r.f.x.btc! ** 2, 0);
        beta = (sxy + 5e-4 * 1) / (sxx + 5e-4);
      }
      // Regime multiplier for each past window, from the windows before it (and for the next window, from all).
      // One value per (window, stock): y doesn't depend on the horizon, and short holiday windows have no 36 h row.
      const byWindow = new Map<number, number[]>();
      const seen = new Set<string>();
      for (const r of rows) {
        const k = `${r.close}|${r.symbol}`;
        if (seen.has(k)) continue;
        seen.add(k);
        byWindow.set(r.close, [...(byWindow.get(r.close) ?? []), (r.y / r.f.s) ** 2]);
      }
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
        if (rs.length < MIN_TRAIN || new Set(rs.map((r) => r.close)).size < MIN_TRAIN_WINDOWS) continue;
        const v = {} as Record<SignalName, number>;
        for (const k of SIGNALS) {
          const z = rs.filter((r) => r.f.x[k] !== undefined)
            .map((r) => ((r.y - r.f.x[k]! * (k === "btc" ? beta : 1)) / r.f.s) ** 2);
          v[k] = z.length >= 10 ? z.reduce((a, b) => a + b, 0) / z.length : PRIOR_VAR[k];
        }
        variance[h] = v;
        const norm = rs.map((r) => { const c = combine(r.f, h); return Math.abs(r.y - c.mean) / (c.scale * regimeAt.get(r.close)!); })
          .sort((a, b) => a - b);
        const k = opts.finiteSample ? Math.ceil((norm.length + 1) * COVERAGE) : Math.ceil(COVERAGE * norm.length);
        q[h] = norm[Math.min(norm.length - 1, k - 1)]!;
        // Signed version: the lower band uses the low tail of (y - mean) / scale, the upper band the high tail.
        const signed = rs.map((r) => { const c = combine(r.f, h); return (r.y - c.mean) / (c.scale * regimeAt.get(r.close)!); })
          .sort((a, b) => a - b);
        const tail = (1 - COVERAGE) / 2, n = signed.length;
        const kk = opts.finiteSample ? Math.ceil((n + 1) * (1 - tail)) : Math.ceil(n * (1 - tail));
        qHi[h] = Math.max(MIN_SIDE_RATIO * q[h]!, signed[Math.min(n - 1, kk - 1)]!);
        qLo[h] = Math.max(MIN_SIDE_RATIO * q[h]!, -signed[Math.max(0, n - kk)]!);
      }
    },

    estimate(ctx: Context): Estimate | undefined {
      const h = nearestHorizon((ctx.window.reopen - ctx.data.asOf) / 3600);
      const f = features(ctx);
      const c = combine(f, h);
      const qh = (q[h] ?? PRIOR_Q) * regimeNow;
      const C = ctx.lastClose.price;
      const [lo, hi] = opts.asymmetric && qLo[h] !== undefined
        ? [qLo[h]! * regimeNow, qHi[h]! * regimeNow] : [qh, qh];
      let lower = C * Math.exp(c.mean - lo * c.scale);
      if (opts.liveFloor && c.minLive !== undefined) lower = Math.min(lower, C * Math.exp(c.minLive));
      return { fair: C * Math.exp(c.mean), lower, upper: C * Math.exp(c.mean + hi * c.scale) };
    },
  };
}
