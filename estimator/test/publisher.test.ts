import { describe, expect, it } from "vitest";
import type { Sources } from "../src/backtest/snapshot.js";
import { toFeedUnits } from "../src/publisher/chain.js";
import { liveEstimates } from "../src/publisher/live.js";

const utc = (s: string) => Date.parse(s) / 1000;
// Never read: both refusals below return before any data is touched.
const noData = {} as Sources;

describe("publisher", () => {
  it("rounds the band outward when converting to feed units", () => {
    const u = toFeedUnits({ fair: 100.123456785, lower: 99.000000001, upper: 101.999999999 });
    expect(u).toEqual({ fair: 10012345679n, lower: 9900000000n, upper: 10200000000n });
  });
  it("keeps lower <= fair <= upper after rounding", () => {
    const u = toFeedUnits({ fair: 50.000000004, lower: 50.000000004, upper: 50.000000004 });
    expect(u.lower <= u.fair && u.fair <= u.upper).toBe(true);
  });
  it("refuses while the market is open", () => {
    const r = liveEstimates(noData, utc("2026-11-24T15:00:00Z"));
    expect(r.estimates).toEqual([]);
    expect(r.refused).toHaveLength(10);
    expect(r.refused[0]!.reason).toMatch(/open/);
  });
  it("refuses more than 48 h before the reopen", () => {
    // Fri Dec 25 03:00 UTC is 70 h before the reopen after Christmas (Sun Dec 27 20:00 ET).
    const r = liveEstimates(noData, utc("2026-12-25T03:00:00Z"));
    expect(r.estimates).toEqual([]);
    expect(r.refused[0]!.reason).toMatch(/70\.0 h before the reopen/);
  });
});

describe("publisher guards", () => {
  it("refuses a band wider than the oracle's 50% limit, judged on the rounded integers", async () => {
    const { bandTooWide } = await import("../src/publisher/live.js");
    expect(bandTooWide({ fair: 100, lower: 75, upper: 125 })).toBe(false); // exactly 50%
    expect(bandTooWide({ fair: 100, lower: 74.999999999, upper: 125 })).toBe(true); // floor pushes it over
    // Under 50% as floats, over 50% once rounded to the integers the oracle checks.
    const e = { fair: 100.0000000049, lower: 75.0000000099, upper: 125.0000000101 };
    expect(((e.upper - e.lower) / e.fair) * 1e4).toBeLessThan(5000);
    expect(bandTooWide(e)).toBe(true);
  });

  it("syncs the calendar through the Christmas closure", async () => {
    const { closedWindows } = await import("../src/data/calendar.js");
    const last = closedWindows(Date.UTC(2026, 11, 1) / 1000, Date.UTC(2026, 11, 30) / 1000).at(-1)!;
    expect(last.kind).toBe("holiday");
    expect(last.days).toContain("2026-12-25");
  });

  it("names every source captured more than 30 minutes before the estimate time", async () => {
    const { staleSources } = await import("../src/publisher/live.js");
    const at = 1_000_000;
    expect(staleSources({ fresh: at - 60, edge: at - 1800, old: at - 1801 }, at)).toEqual([["old", at - 1801]]);
  });

  it("skips a stock whose newer estimate is already on-chain and keeps going when one publish fails", async () => {
    const { publishEstimates } = await import("../src/publisher/chain.js");
    const tok = (n: number) => `0x${String(n).padStart(40, "0")}` as `0x${string}`;
    const d = { oracle: tok(99), AAPL: { token: tok(1) }, MSFT: { token: tok(2) }, NVDA: { token: tok(3) }, TSLA: { token: tok(4) } } as never;
    const sent: string[] = [];
    const pub = {
      readContract: async ({ functionName, args }: { functionName: string; args: [string, bigint?] }) => {
        if (functionName === "assets") return [tok(7), args[0] === tok(1) || args[0] === tok(4) ? 1n : 0n];
        if (functionName === "estimate") return { asOf: 2000n }; // AAPL and TSLA already have an estimate at t = 2000
        throw new Error(functionName);
      },
      simulateContract: async ({ args }: { args: [string] }) => {
        if (args[0] === tok(2)) throw new Error("MSFT reverted\nlong details");
        return { request: { args } };
      },
      waitForTransactionReceipt: async () => ({ status: "success", gasUsed: 1n }),
    };
    const wallet = { writeContract: async (r: { args: [string] }) => { sent.push(r.args[0]); return "0xhash"; } };
    const c = { pub, wallet, chain: {}, account: tok(5), signer: {} } as never;
    const est = (symbol: string, asOf: number) => ({ symbol, asOf, estimate: { fair: 100, lower: 99, upper: 101 } }) as never;
    const out = await publishEstimates(c, d, [est("AAPL", 1500), est("TSLA", 2000), est("MSFT", 2500), est("NVDA", 2500)], 0);
    expect(out.map((o) => o.status)).toEqual([
      "skipped: oracle already has a newer estimate", "skipped: oracle already has a newer estimate",
      "failed: MSFT reverted", "published",
    ]);
    expect(sent).toEqual([tok(3)]);
  });

  it("retries a publish once after a dropped request", async () => {
    const { publishEstimates } = await import("../src/publisher/chain.js");
    const tok = (n: number) => `0x${String(n).padStart(40, "0")}` as `0x${string}`;
    let calls = 0;
    const pub = {
      readContract: async () => [tok(7), 0n],
      simulateContract: async ({ args }: { args: [string] }) => {
        if (calls++ === 0) throw new Error("HTTP request failed.");
        return { request: { args } };
      },
      waitForTransactionReceipt: async () => ({ status: "success", gasUsed: 1n }),
    };
    const c = { pub, wallet: { writeContract: async () => "0xhash" }, chain: {}, account: tok(5), signer: {} } as never;
    const out = await publishEstimates(c, { oracle: tok(99), AAPL: { token: tok(1) } } as never,
      [{ symbol: "AAPL", asOf: 1, estimate: { fair: 100, lower: 99, upper: 101 } } as never], 0);
    expect(out.map((o) => o.status)).toEqual(["published"]);
    expect(calls).toBe(2);
  });
});

describe("band fitting", () => {
  it("passes a band within the limit through untouched", async () => {
    const { fitBand } = await import("../src/publisher/live.js");
    const e = { fair: 100, lower: 80, upper: 120 };
    expect(fitBand(e)).toEqual({ estimate: e });
  });

  it("trims only the top of a band that is too wide, keeping the safe and fair values", async () => {
    const { fitBand, bandTooWide } = await import("../src/publisher/live.js");
    const e = { fair: 71.14, lower: 46.17, upper: 109.5 };
    const r = fitBand(e)!;
    expect(r.trimmedFrom).toBe(109.5);
    expect(r.estimate.lower).toBe(46.17);
    expect(r.estimate.fair).toBe(71.14);
    expect(bandTooWide(r.estimate)).toBe(false);
    const u = toFeedUnits(r.estimate);
    expect(u.upper >= u.fair).toBe(true);
    // As wide as the oracle allows, to the last integer: the top is cut no more than it has to be.
    expect((u.upper + 1n - u.lower) * 10_000n > u.fair * 5_000n).toBe(true);
  });

  it("refuses when the safe value alone is more than 50% under the fair value", async () => {
    const { fitBand } = await import("../src/publisher/live.js");
    expect(fitBand({ fair: 100, lower: 49.9, upper: 101 })).toBeUndefined();
    expect(fitBand({ fair: 100, lower: 50, upper: 101 })!.estimate.upper).toBeCloseTo(100, 6);
  });

  it("still publishes a fresh safe value when a 40% crash shows on both the DEX and the perp", async () => {
    const { Snapshot } = await import("../src/backtest/snapshot.js");
    const { SYMBOLS } = await import("../src/data/paths.js");
    const { Series } = await import("../src/data/series.js");
    const { createPrevu } = await import("../src/model/prevu.js");
    const { fitBand, bandTooWide } = await import("../src/publisher/live.js");
    const H = 3600, CLOSE = utc("2026-11-14T01:00:00Z"), REOPEN = utc("2026-11-16T01:00:00Z");
    const feed: { t: number; price: number; round: number }[] = [];
    for (let t = CLOSE - 6 * 86400; t < CLOSE; t += H) feed.push({ t, price: 100, round: feed.length + 1 });
    const trades: { t: number; price: number; pool: string }[] = [];
    for (let t = CLOSE - 5 * 86400 + 600; t < CLOSE; t += 600) trades.push({ t, price: 100, pool: "good" });
    for (let k = 0; k < 30; k++) trades.push({ t: CLOSE + 20 * H + k * 60, price: 60, pool: "good" });
    const perp: { t: number; close: number }[] = [];
    for (let t = CLOSE - 7 * 86400; t < CLOSE; t += H) perp.push({ t, close: 100 });
    perp.push({ t: CLOSE + 20 * H, close: 60 });
    const empty = new Series<never>([]);
    const only = <T,>(s: T) => Object.fromEntries(SYMBOLS.map((x) => [x, x === "NVDA" ? s : empty]));
    const src = {
      feeds: only(new Series(feed)),
      dex: only(new Series(trades.map((x, i) => ({ ...x, block: i, i: 0, quote: "USD" as const, stock: 1 })))),
      perps: only(new Series(perp.map((c) => ({ ...c, open: c.close, high: c.close, low: c.close, volume: 1, interval: "1h" })))),
      usd: { usdPrice: (t: { price: number }) => t.price }, btc: empty,
    } as unknown as Sources;
    const e = createPrevu().estimate({
      symbol: "NVDA", window: { close: CLOSE, reopen: REOPEN, kind: "weekend", days: [] },
      lastClose: { t: CLOSE - H, price: 100, round: 1 }, data: new Snapshot(src, CLOSE + 21 * H),
    })!;
    expect(bandTooWide(e)).toBe(true); // the model's own band is wider than the oracle takes
    const r = fitBand(e)!;
    expect(r.estimate.lower).toBe(e.lower);
    expect(r.estimate.lower).toBeLessThanOrEqual(60); // the safe value is at or under the crash price
  });
});
