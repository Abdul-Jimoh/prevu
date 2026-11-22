import { describe, expect, it } from "vitest";
import { buildCases, run, summarize } from "../src/backtest/harness.js";
import { fridayClose } from "../src/backtest/baselines.js";
import { Snapshot, type Sources } from "../src/backtest/snapshot.js";
import { Series } from "../src/data/series.js";
import { SYMBOLS } from "../src/data/paths.js";
import type { Estimator } from "../src/backtest/types.js";

const utc = (s: string) => Date.parse(s) / 1000;
// Weekend of Nov 13–15, 2026: close Fri 20:00 EST = Sat 01:00Z, reopen Sun 20:00 EST = Mon 01:00Z.
const CLOSE = utc("2026-11-14T01:00:00Z");
const REOPEN = utc("2026-11-16T01:00:00Z");

function fakeSources(rounds: { t: number; price: number }[], trades: { t: number; price: number }[] = []): Sources {
  const feed = new Series(rounds.map((r, i) => ({ ...r, round: i + 1 })));
  const empty = new Series<never>([]);
  const dex = new Series(trades.map((x, i) => ({ ...x, block: i, i: 0, pool: "p", quote: "USD" as const, stock: 1 })));
  return {
    feeds: Object.fromEntries(SYMBOLS.map((s) => [s, s === "NVDA" ? feed : empty])),
    dex: Object.fromEntries(SYMBOLS.map((s) => [s, s === "NVDA" ? dex : empty])),
    perps: Object.fromEntries(SYMBOLS.map((s) => [s, empty])),
    usd: { usdPrice: (t: { price: number }) => t.price },
    btc: empty,
  } as unknown as Sources;
}

describe("backtest harness", () => {
  it("takes the last round before the close as the baseline and the reopen round as the target", () => {
    const src = fakeSources([{ t: CLOSE - 5 * 3600, price: 100 }, { t: REOPEN + 3, price: 103 }]);
    const { cases } = buildCases(src, CLOSE - 86400, REOPEN + 86400);
    expect(cases).toHaveLength(1);
    expect(cases[0]!.baselineAgeH).toBeCloseTo(5);
    const results = run(src, cases, [fridayClose]);
    expect(results.every((r) => r.estimate!.fair === 100)).toBe(true);
    expect(results[0]!.errBps).toBeCloseTo((100 / 103 - 1) * 1e4);
  });

  it("skips a window where the feed updated while it should have been closed", () => {
    const src = fakeSources([{ t: CLOSE - 3600, price: 100 }, { t: CLOSE + 7200, price: 101 }, { t: REOPEN, price: 102 }]);
    const { cases, skipped } = buildCases(src, CLOSE - 86400, REOPEN + 86400);
    expect(cases).toHaveLength(0);
    expect(skipped.find((s) => s.startsWith("NVDA"))).toMatch(/updated while closed/);
  });

  it("only lets an estimator see data from before its estimate time", () => {
    const trades = [0, 1, 2, 3, 4, 5].map((k) => ({ t: CLOSE + k * 3600 * 8, price: 100 + k }));
    const src = fakeSources([{ t: CLOSE - 3600, price: 100 }, { t: REOPEN, price: 105 }], trades);
    const seen: number[] = [];
    const spy: Estimator = {
      name: "spy", description: "",
      estimate: ({ data }) => {
        const all = data.dex("NVDA", 0);
        for (const t of all) expect(t.t).toBeLessThan(data.asOf);
        expect(data.feedLast("NVDA")!.t).toBeLessThan(data.asOf);
        seen.push(all.length);
        return undefined;
      },
    };
    run(src, buildCases(src, CLOSE - 86400, REOPEN + 86400).cases, [spy]);
    expect(seen.length).toBeGreaterThan(0);
    expect(new Snapshot(src, CLOSE + 8 * 3600).dex("NVDA", 0)).toHaveLength(1); // the trade at exactly asOf is excluded
  });

  it("scores against the baseline", () => {
    const src = fakeSources([{ t: CLOSE - 3600, price: 100 }, { t: REOPEN, price: 110 }]);
    const better: Estimator = { name: "better", description: "", estimate: () => ({ fair: 108, lower: 105, upper: 112 }) };
    const s = summarize(run(src, buildCases(src, CLOSE - 86400, REOPEN + 86400).cases, [fridayClose, better]));
    const b = s.find((x) => x.estimator === "better")!;
    expect(b.beatsBaseline).toBe(1);
    expect(b.coverage).toBe(1);
    expect(s.find((x) => x.estimator === "friday-close")!.coverage).toBeNull();
  });
});
