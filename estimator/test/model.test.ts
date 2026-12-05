import { describe, expect, it } from "vitest";
import { buildCases, run } from "../src/backtest/harness.js";
import { Snapshot, type Sources } from "../src/backtest/snapshot.js";
import type { Estimator, TrainingCase } from "../src/backtest/types.js";
import { SYMBOLS } from "../src/data/paths.js";
import { Series } from "../src/data/series.js";
import { createPrevu } from "../src/model/prevu.js";
import { perpSignal, vetPools, weightedMedian } from "../src/model/signals.js";

const utc = (s: string) => Date.parse(s) / 1000;
const H = 3600;
const CLOSE = utc("2026-11-14T01:00:00Z"); // Fri Nov 13 20:00 EST
const REOPEN = utc("2026-11-16T01:00:00Z");

/** A flat $100 feed updated hourly on weekdays before the close, then the reopen round. */
function feedRounds(reopenPrice = 100) {
  const rows = [];
  for (let t = CLOSE - 6 * 86400; t < CLOSE; t += H) rows.push({ t, price: 100, round: rows.length + 1 });
  rows.push({ t: REOPEN, price: reopenPrice, round: rows.length + 1 });
  return rows;
}

function fake(opts: { trades?: { t: number; price: number; pool: string }[]; perp?: { t: number; close: number }[]; reopen?: number }): Sources {
  const empty = new Series<never>([]);
  const feed = new Series(feedRounds(opts.reopen));
  const dex = new Series((opts.trades ?? []).map((x, i) => ({ ...x, block: i, i: 0, quote: "USD" as const, stock: 1 })));
  const perp = new Series((opts.perp ?? []).map((c) => ({ ...c, open: c.close, high: c.close, low: c.close, volume: 1, interval: "1h" })));
  return {
    feeds: Object.fromEntries(SYMBOLS.map((s) => [s, s === "NVDA" ? feed : empty])),
    dex: Object.fromEntries(SYMBOLS.map((s) => [s, s === "NVDA" ? dex : empty])),
    perps: Object.fromEntries(SYMBOLS.map((s) => [s, s === "NVDA" ? perp : empty])),
    usd: { usdPrice: (t: { price: number }) => t.price },
    btc: empty,
  } as unknown as Sources;
}

/** Weekday trades every 10 minutes in the 5 days before the close (skipping the closed hours is not needed here). */
function weekdayTrades(pool: string, price: number) {
  const out = [];
  for (let t = CLOSE - 5 * 86400 + 600; t < CLOSE; t += 600) out.push({ t, price, pool });
  return out;
}

describe("signals", () => {
  it("weighted median picks the value holding half the weight", () => {
    expect(weightedMedian([1, 2, 3], [1, 1, 5])).toBe(3);
    expect(weightedMedian([1, 2, 3], [1, 1, 1])).toBe(2);
  });

  it("vets out a pool that sat far from the feed while the market was open, and keeps a close one's bias", () => {
    const src = fake({ trades: [...weekdayTrades("good", 100.1), ...weekdayTrades("junk", 103)].sort((a, b) => a.t - b.t) });
    const vet = vetPools(new Snapshot(src, CLOSE + H), "NVDA", CLOSE);
    expect([...vet.keys()]).toEqual(["good"]);
    expect(vet.get("good")!.biasLog).toBeCloseTo(Math.log(1.001), 6);
  });

  it("drops a perp that doesn't trade one-for-one with the feed (e.g. after a contract rescale)", () => {
    const hourly = (price: number) => Array.from({ length: 48 }, (_, k) => ({ t: CLOSE - 48 * H + k * H + H, close: price })).filter((c) => c.t < CLOSE + 2 * H);
    const ok = fake({ perp: [...hourly(100.2), { t: CLOSE + 2 * H, close: 102 }] });
    const sig = perpSignal(new Snapshot(ok, CLOSE + 3 * H), "NVDA", CLOSE, 100);
    expect(sig?.x).toBeCloseTo(Math.log(102 / 100) - Math.log(1.002), 6);
    const rescaled = fake({ perp: [...hourly(12.5), { t: CLOSE + 2 * H, close: 12.6 }] });
    expect(perpSignal(new Snapshot(rescaled, CLOSE + 3 * H), "NVDA", CLOSE, 100)).toBeUndefined();
  });
});

describe("prevu estimator", () => {
  it("falls back to the last close with a band when no live signal exists", () => {
    const src = fake({});
    const est = createPrevu().estimate({ symbol: "NVDA", window: { close: CLOSE, reopen: REOPEN, kind: "weekend", days: [] }, lastClose: { t: CLOSE - H, price: 100, round: 1 }, data: new Snapshot(src, CLOSE + 10 * H) })!;
    expect(est.fair).toBeCloseTo(100);
    expect(est.lower).toBeLessThan(100);
    expect(est.upper).toBeGreaterThan(100);
  });

  it("moves toward the vetted DEX price on the weekend", () => {
    const weekend = Array.from({ length: 30 }, (_, k) => ({ t: CLOSE + 20 * H + k * 60, price: 104, pool: "good" }));
    const src = fake({ trades: [...weekdayTrades("good", 100), ...weekend] });
    const est = createPrevu().estimate({ symbol: "NVDA", window: { close: CLOSE, reopen: REOPEN, kind: "weekend", days: [] }, lastClose: { t: CLOSE - H, price: 100, round: 1 }, data: new Snapshot(src, CLOSE + 21 * H) })!;
    expect(est.fair).toBeGreaterThan(101);
    expect(est.fair).toBeLessThan(104);
  });

  it("puts the safe value at or below the token's own price when one live source shows a crash", () => {
    // The DEX trades at $60 on the weekend after a $100 close; no other live source.
    const weekend = Array.from({ length: 30 }, (_, k) => ({ t: CLOSE + 20 * H + k * 60, price: 60, pool: "good" }));
    const src = fake({ trades: [...weekdayTrades("good", 100), ...weekend] });
    const ctx = { symbol: "NVDA" as const, window: { close: CLOSE, reopen: REOPEN, kind: "weekend" as const, days: [] }, lastClose: { t: CLOSE - H, price: 100, round: 1 }, data: new Snapshot(src, CLOSE + 21 * H) };
    const shipped = createPrevu().estimate(ctx)!;
    expect(shipped.lower).toBeLessThanOrEqual(60 + 1e-9);
    // Without the floor the safe value sits above it. The closeDisagreement option (not shipped) widens the band.
    const old = createPrevu({ liveFloor: false }).estimate(ctx)!;
    const wide = createPrevu({ closeDisagreement: true, liveFloor: false }).estimate(ctx)!;
    expect(old.lower).toBeGreaterThan(60);
    expect((wide.upper - wide.lower) / wide.fair).toBeGreaterThan((old.upper - old.lower) / old.fair);
  });
});

describe("short holiday windows", () => {
  it("keeps the band finite after training on a 24 h holiday window (no 36 h rows)", () => {
    const src = fake({});
    const prevu = createPrevu();
    const past: TrainingCase[] = [];
    // Six past windows, one of them a 24 h holiday, each with 12 h and 1 h rows for all 10 stocks (so the regime
    // term, deduped per (window, stock), sees several stocks per window).
    for (let w = 0; w < 6; w++) {
      const close = CLOSE - (6 - w) * 7 * 86400;
      const reopen = close + (w === 3 ? 24 : 48) * H;
      const window = { close, reopen, kind: (w === 3 ? "holiday" : "weekend") as "holiday" | "weekend", days: [] };
      for (let k = 0; k < SYMBOLS.length; k++) for (const h of [12, 1]) {
        past.push({ hoursBeforeReopen: h, target: 100 * (1 + ((k % 5) - 2) / 100),
          ctx: { symbol: SYMBOLS[k]!, window, lastClose: { t: close - H, price: 100, round: 1 }, data: new Snapshot(src, reopen - h * H) } });
      }
    }
    prevu.train!(past);
    const e = prevu.estimate({ symbol: "NVDA", window: { close: CLOSE, reopen: REOPEN, kind: "weekend", days: [] }, lastClose: { t: CLOSE - H, price: 100, round: 1 }, data: new Snapshot(src, REOPEN - 1 * H) })!;
    for (const v of [e.fair, e.lower, e.upper]) expect(Number.isFinite(v)).toBe(true);
    expect(e.lower).toBeLessThan(e.fair);
    // A model rebuilt from the saved state (as the publisher caches it, through JSON) estimates exactly the same.
    const copy = createPrevu();
    copy.load(JSON.parse(JSON.stringify(prevu.state())));
    const ctx = { symbol: "NVDA" as const, window: { close: CLOSE, reopen: REOPEN, kind: "weekend" as const, days: [] }, lastClose: { t: CLOSE - H, price: 100, round: 1 }, data: new Snapshot(src, REOPEN - 1 * H) };
    expect(copy.estimate(ctx)).toEqual(prevu.estimate(ctx));
    // And an estimate inside a 24 h holiday window itself.
    const hol = { close: CLOSE, reopen: CLOSE + 24 * H, kind: "holiday" as const, days: [] };
    for (const symbol of ["NVDA", "AAPL"] as const) {
      const x = prevu.estimate({ symbol, window: hol, lastClose: { t: CLOSE - H, price: 100, round: 1 }, data: new Snapshot(src, CLOSE + 12 * H) })!;
      for (const v of [x.fair, x.lower, x.upper]) expect(Number.isFinite(v)).toBe(true);
      expect(x.lower).toBeLessThan(x.upper);
    }
  });
});

describe("walk-forward training", () => {
  it("never shows an estimator the outcome of a window that hadn't reopened when the current one closed", () => {
    // Two consecutive weekends with feed rounds on each side.
    const W1 = { close: utc("2026-11-07T01:00:00Z"), reopen: utc("2026-11-09T01:00:00Z") };
    const rounds = [
      { t: W1.close - H, price: 100 }, { t: W1.reopen, price: 101 },
      { t: CLOSE - H, price: 101 }, { t: REOPEN, price: 102 },
    ].map((r, i) => ({ ...r, round: i + 1 }));
    const src = fake({});
    (src.feeds as Record<string, unknown>).NVDA = new Series(rounds);
    const seen: { close: number; maxReopen: number }[] = [];
    let current = 0;
    const spy: Estimator = {
      name: "spy", description: "",
      train: (past: TrainingCase[]) => seen.push({ close: current, maxReopen: Math.max(0, ...past.map((p) => p.ctx.window.reopen)) }),
      estimate: (ctx) => { current = ctx.window.close; return undefined; },
    };
    const { cases } = buildCases(src, W1.close - 86400, REOPEN + 86400);
    run(src, cases, [spy]);
    expect(seen).toHaveLength(2);
    expect(seen[0]!.maxReopen).toBe(0); // first window: nothing to learn from
    expect(seen[1]!.maxReopen).toBe(W1.reopen); // second: only the first weekend
    expect(seen[1]!.maxReopen).toBeLessThanOrEqual(CLOSE);
  });
});
