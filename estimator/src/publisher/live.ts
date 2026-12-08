import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildCases, trainingCases } from "../backtest/harness.js";
import { Snapshot, type Sources } from "../backtest/snapshot.js";
import type { Estimate } from "../backtest/types.js";
import { windowAt, type ClosedWindow } from "../data/calendar.js";
import { DERIVED, RAW, SYMBOLS, type Symbol } from "../data/paths.js";
import { blockTimestamp } from "../data/time.js";
import { createPrevu, type PrevuState } from "../model/prevu.js";

/**
 * Estimates further than this before the reopen are refused: the earliest trained horizon is 47 h, so this covers
 * a whole weekend, but not the first day of a longer (holiday) closure.
 */
export const MAX_HOURS_BEFORE_REOPEN = 48;
/** A live estimate needs every source captured to within this many seconds of the estimate time. */
export const MAX_DATA_LAG = 30 * 60;
/** The oracle's MAX_BAND_BPS: wider bands would revert on-chain, so they are refused here first. */
export const MAX_BAND_BPS = 5_000;

/** Prices as feed integers (8 decimals): the band is rounded outward so it never narrows. */
export function toFeedUnits(e: Estimate, decimals = 8) {
  const k = 10 ** decimals;
  const fair = BigInt(Math.round(e.fair * k));
  let lower = BigInt(Math.floor(e.lower * k));
  let upper = BigInt(Math.ceil(e.upper * k));
  if (lower > fair) lower = fair;
  if (upper < fair) upper = fair;
  return { fair, lower, upper };
}

/** True when the band, as the feed integers the oracle will check, is wider than MAX_BAND_BPS. */
export function bandTooWide(e: Estimate): boolean {
  const u = toFeedUnits(e);
  return (u.upper - u.lower) * 10_000n > u.fair * BigInt(MAX_BAND_BPS);
}

/**
 * Fits the band inside MAX_BAND_BPS by trimming its top, which no lender reads, so a crash wide enough to stretch
 * the band still gets a fresh safe value instead of leaving the pre-crash one readable until it goes stale. The
 * safe value (lower) and the fair value are never moved. Returns undefined when even upper = fair would be too
 * wide, i.e. the safe value sits more than 50% under the fair value; that estimate is refused.
 */
export function fitBand(e: Estimate): { estimate: Estimate; trimmedFrom?: number } | undefined {
  if (!bandTooWide(e)) return { estimate: e };
  const u = toFeedUnits(e);
  const maxUpper = u.lower + (u.fair * BigInt(MAX_BAND_BPS)) / 10_000n;
  if (maxUpper < u.fair) return undefined;
  // Just under the integer, so toFeedUnits' rounding up lands on it, never above; never below the fair value.
  const fitted = { ...e, upper: Math.max(e.fair, (Number(maxUpper) - 0.5) / 1e8) };
  return bandTooWide(fitted) ? undefined : { estimate: fitted, trimmedFrom: e.upper };
}

/** Sources captured less recently than `at` minus MAX_DATA_LAG. */
export function staleSources(horizon: Record<string, number>, at: number): [string, number][] {
  return Object.entries(horizon).filter(([, t]) => t < at - MAX_DATA_LAG);
}
const TRAIN_FROM = Date.UTC(2026, 7, 1) / 1000;

export type LiveEstimate = {
  symbol: Symbol;
  asOf: number;
  window: ClosedWindow;
  hoursBeforeReopen: number;
  lastClose: number;
  estimate: Estimate;
  /** Signals the fair value used (dex, perp), from the model's features. */
  signals: string[];
  /** Set when the estimate falls outside the trained horizons; the publisher refuses these unless forced. */
  flag?: "early";
  /** The model's own upper band, when it was trimmed to fit the oracle's width limit (see fitBand). */
  modelUpper?: number;
};

export type Refusal = { symbol: Symbol; reason: string };

/** How far each source has been captured, in unix seconds. A live estimate can't use data past these. */
export function dataHorizon(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const dir of ["swaps", "swaps-b", "swaps-c"]) {
    const p = join(RAW, dir, "_state.json");
    if (existsSync(p)) out[dir] = blockTimestamp(JSON.parse(readFileSync(p, "utf8")).next - 1);
  }
  const iso = (x: string) => Math.floor(Date.parse(x) / 1000);
  for (const coin of ["BTC", "ETH", ...SYMBOLS.map((s) => `xyz_${s}`)]) {
    const p = join(RAW, "hl", `${coin}_1m.json`);
    if (existsSync(p)) out[`hl:${coin}`] = iso(JSON.parse(readFileSync(p, "utf8")).lastCapturedAt);
  }
  for (const s of SYMBOLS) {
    const p = join(RAW, "feeds", `${s}.json`);
    if (existsSync(p)) out[`feed:${s}`] = iso(JSON.parse(readFileSync(p, "utf8")).capturedAt);
  }
  return out;
}

/**
 * Prevu's estimate for every stock at time `t`, trained walk-forward exactly as in the backtest: on every past
 * case that reopened before this window closed. Returns refusals for stocks it can't or shouldn't estimate.
 */
export function liveEstimates(src: Sources, t: number, opts: { allowEarly?: boolean } = {}): { estimates: LiveEstimate[]; refused: Refusal[] } {
  const window = windowAt(t);
  if (!window) return { estimates: [], refused: SYMBOLS.map((symbol) => ({ symbol, reason: "market open at this time" })) };
  const hoursBeforeReopen = (window.reopen - t) / 3600;
  if (hoursBeforeReopen > MAX_HOURS_BEFORE_REOPEN && !opts.allowEarly) {
    const reason = `${hoursBeforeReopen.toFixed(1)} h before the reopen; estimates start ${MAX_HOURS_BEFORE_REOPEN} h before it`;
    return { estimates: [], refused: SYMBOLS.map((symbol) => ({ symbol, reason })) };
  }
  const prevu = createPrevu();
  // Training uses only closures that reopened before this one closed, so it is the same for every estimate in this
  // closure: train once, keep the learned state, and reuse it (retraining loads every past trade and needs ~750 MB).
  const cacheFile = join(DERIVED, "model", `prevu-${window.close}.json`);
  if (existsSync(cacheFile)) prevu.load(JSON.parse(readFileSync(cacheFile, "utf8")) as PrevuState);
  else {
    const { cases } = buildCases(src, TRAIN_FROM, window.close);
    prevu.train!(trainingCases(src, cases, window.close));
    mkdirSync(join(DERIVED, "model"), { recursive: true });
    writeFileSync(cacheFile, JSON.stringify(prevu.state()));
  }

  const data = new Snapshot(src, t);
  const estimates: LiveEstimate[] = [];
  const refused: Refusal[] = [];
  for (const symbol of SYMBOLS) {
    const last = src.feeds[symbol].lastBefore(window.close);
    if (!last) { refused.push({ symbol, reason: "no official round before the close" }); continue; }
    const after = src.feeds[symbol].firstAtOrAfter(window.close);
    if (after && after.t < t) { refused.push({ symbol, reason: "official feed updated inside the window" }); continue; }
    const ctx = { symbol, window, lastClose: last, data };
    const e = prevu.estimate(ctx);
    if (!e || !(e.lower > 0 && e.lower <= e.fair && e.fair <= e.upper)) { refused.push({ symbol, reason: "no valid estimate" }); continue; }
    const fit = fitBand(e);
    if (!fit) { refused.push({ symbol, reason: `safe value ${(((e.fair - e.lower) / e.fair) * 1e4).toFixed(0)} bps under the fair value is wider than the oracle accepts` }); continue; }
    const signals = Object.keys(prevu.features(ctx).x).filter((k) => k !== "close");
    estimates.push({
      symbol, asOf: t, window, hoursBeforeReopen, lastClose: last.price, estimate: fit.estimate, signals,
      ...(fit.trimmedFrom !== undefined ? { modelUpper: fit.trimmedFrom } : {}),
      ...(hoursBeforeReopen > MAX_HOURS_BEFORE_REOPEN ? { flag: "early" as const } : {}),
    });
  }
  return { estimates, refused };
}
