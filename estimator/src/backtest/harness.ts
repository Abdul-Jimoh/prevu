import { closedWindows, type ClosedWindow } from "../data/calendar.js";
import type { Round } from "../data/feeds.js";
import { SYMBOLS, type Symbol } from "../data/paths.js";
import { Snapshot, type Sources } from "./snapshot.js";
import type { Estimate, Estimator, TrainingCase } from "./types.js";

/** Estimate times, in hours before the reopen. 47 h is one hour after a weekend close (Fri 21:00 ET). */
export const HORIZONS_H = [47, 42, 36, 24, 12, 6, 1, 0.05] as const;

/** One weekend (or holiday) for one stock: what lenders saw, and what the feed said when it came back. */
export type Case = {
  symbol: Symbol;
  window: ClosedWindow;
  lastClose: Round;
  /** Hours between the last official round and the window's close: how stale the baseline already was. */
  baselineAgeH: number;
  target: Round;
  /** Median of the rounds in the first 30 minutes after the reopen: less sensitive to one noisy first print. */
  targetRobust: number;
};

export type Result = {
  estimator: string;
  symbol: Symbol;
  close: number;
  reopen: number;
  kind: ClosedWindow["kind"];
  hoursBeforeReopen: number;
  target: number;
  lastClose: number;
  baselineAgeH: number;
  estimate: Estimate | null;
  /** (fair / target - 1) in basis points. */
  errBps: number | null;
  targetRobust: number;
  /** (fair / targetRobust - 1) in basis points. */
  errRobustBps: number | null;
};

/** The reopen round must land within this many seconds of the scheduled reopen to count as the target. */
const REOPEN_TOLERANCE = 3600;

/** Builds every complete case: a last round before the close and a first round at the reopen. */
export function buildCases(src: Sources, from: number, to: number): { cases: Case[]; skipped: string[] } {
  const cases: Case[] = [];
  const skipped: string[] = [];
  for (const window of closedWindows(from, to)) {
    for (const symbol of SYMBOLS) {
      const feed = src.feeds[symbol];
      const lastClose = feed.lastBefore(window.close);
      const target = feed.firstAtOrAfter(window.close);
      const label = `${symbol} ${new Date(window.reopen * 1000).toISOString().slice(0, 10)}`;
      if (!lastClose) { skipped.push(`${label}: feed had not started`); continue; }
      if (!target || target.t > window.reopen + REOPEN_TOLERANCE) { skipped.push(`${label}: no reopen round yet`); continue; }
      if (target.t < window.reopen - 120) { skipped.push(`${label}: feed updated while closed (${new Date(target.t * 1000).toISOString()})`); continue; }
      const early = feed.between(target.t, target.t + 1800).map((r) => r.price).sort((a, b) => a - b);
      const m = early.length >> 1;
      const targetRobust = early.length % 2 ? early[m]! : (early[m - 1]! + early[m]!) / 2;
      cases.push({ symbol, window, lastClose, target, targetRobust, baselineAgeH: (window.close - lastClose.t) / 3600 });
    }
  }
  return { cases, skipped };
}

const ctxOf = (src: Sources, c: Case, h: number) => ({
  symbol: c.symbol, window: c.window, lastClose: c.lastClose, data: new Snapshot(src, c.window.reopen - h * 3600),
});

/** Training cases for an estimate made in a window that closed at `close`: every case that reopened by then. */
export function trainingCases(src: Sources, cases: Case[], close: number): TrainingCase[] {
  return cases.filter((p) => p.window.reopen <= close).flatMap((p) =>
    HORIZONS_H.filter((h) => p.window.reopen - h * 3600 > p.window.close)
      .map((h) => ({ ctx: ctxOf(src, p, h), hoursBeforeReopen: h, target: p.target.price })));
}

export function run(src: Sources, cases: Case[], estimators: Estimator[]): Result[] {
  const out: Result[] = [];
  const ordered = [...cases].sort((a, b) => a.window.reopen - b.window.reopen);
  let trainedFor = -1;
  for (const c of ordered) {
    if (c.window.close !== trainedFor) {
      trainedFor = c.window.close;
      const past = trainingCases(src, ordered, c.window.close);
      for (const est of estimators) est.train?.(past);
    }
    for (const h of HORIZONS_H) {
      const asOf = c.window.reopen - h * 3600;
      if (asOf <= c.window.close) continue;
      const ctx = ctxOf(src, c, h);
      for (const est of estimators) {
        const e = est.estimate(ctx) ?? null;
        out.push({
          estimator: est.name, symbol: c.symbol, close: c.window.close, reopen: c.window.reopen, kind: c.window.kind,
          hoursBeforeReopen: h, target: c.target.price, lastClose: c.lastClose.price, baselineAgeH: c.baselineAgeH,
          estimate: e, errBps: e ? (e.fair / c.target.price - 1) * 1e4 : null,
          targetRobust: c.targetRobust, errRobustBps: e ? (e.fair / c.targetRobust - 1) * 1e4 : null,
        });
      }
    }
  }
  return out;
}

export type Summary = {
  estimator: string;
  hoursBeforeReopen: number;
  cases: number;
  /** Cases where the estimator returned nothing. */
  missing: number;
  meanAbsBps: number;
  medianAbsBps: number;
  /** Median absolute error against the robust (first 30 minutes) target. */
  medianAbsRobustBps: number;
  p90AbsBps: number;
  maxAbsBps: number;
  /** Share of cases where the target fell inside [lower, upper]; null for point estimators. */
  coverage: number | null;
  meanBandBps: number | null;
  /** Share of banded cases where the reopen price fell below the lower band: the side a lender relies on. */
  belowLower: number | null;
  /** Share of cases with a smaller absolute error than the Friday close. */
  beatsBaseline: number | null;
};

const quantile = (xs: number[], p: number) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))]!;
};

const median = (xs: number[]) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

export function summarize(results: Result[], baseline = "friday-close"): Summary[] {
  const groups = new Map<string, Result[]>();
  for (const r of results) {
    const k = `${r.estimator}|${r.hoursBeforeReopen}`;
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  const base = new Map(results.filter((r) => r.estimator === baseline)
    .map((r) => [`${r.symbol}|${r.reopen}|${r.hoursBeforeReopen}`, Math.abs(r.errBps!)]));
  return [...groups.values()].map((rs) => {
    const got = rs.filter((r) => r.estimate);
    const abs = got.map((r) => Math.abs(r.errBps!));
    const banded = got.filter((r) => r.estimate!.upper > r.estimate!.lower);
    const vsBase = got.map((r) => [Math.abs(r.errBps!), base.get(`${r.symbol}|${r.reopen}|${r.hoursBeforeReopen}`)] as const)
      .filter(([, b]) => b !== undefined);
    return {
      estimator: rs[0]!.estimator,
      hoursBeforeReopen: rs[0]!.hoursBeforeReopen,
      cases: rs.length,
      missing: rs.length - got.length,
      meanAbsBps: abs.reduce((a, b) => a + b, 0) / (abs.length || NaN),
      medianAbsBps: median(abs),
      medianAbsRobustBps: median(got.map((r) => Math.abs(r.errRobustBps!))),
      p90AbsBps: quantile(abs, 0.9),
      maxAbsBps: abs.length ? Math.max(...abs) : NaN,
      coverage: banded.length ? banded.filter((r) => r.target >= r.estimate!.lower && r.target <= r.estimate!.upper).length / banded.length : null,
      belowLower: banded.length ? banded.filter((r) => r.target < r.estimate!.lower).length / banded.length : null,
      meanBandBps: banded.length ? banded.reduce((a, r) => a + (r.estimate!.upper - r.estimate!.lower) / r.estimate!.fair * 1e4, 0) / banded.length : null,
      beatsBaseline: rs[0]!.estimator === baseline || !vsBase.length ? null : vsBase.filter(([e, b]) => e < b!).length / vsBase.length,
    };
  });
}
