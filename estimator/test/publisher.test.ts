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
  it("refuses more than 36 h before the reopen", () => {
    // Sat Nov 21 03:00 UTC is 46 h before the Sun 20:00 ET reopen.
    const r = liveEstimates(noData, utc("2026-11-21T03:00:00Z"));
    expect(r.estimates).toEqual([]);
    expect(r.refused[0]!.reason).toMatch(/46\.0 h before the reopen/);
  });
});
