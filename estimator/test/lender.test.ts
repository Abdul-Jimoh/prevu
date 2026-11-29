import { describe, expect, it } from "vitest";
import { haircutFrom, lenderAnalysis, stats } from "../src/analysis/lender.js";

describe("lender analysis", () => {
  it("sets the haircut at the 95th percentile of past gaps and never below zero", () => {
    expect(haircutFrom(Array.from({ length: 100 }, (_, i) => (i + 1) / 1000))).toBe(0.095);
    expect(haircutFrom([-0.02, -0.01, -0.03])).toBe(0);
  });

  it("counts over-valuation only when the policy sat above the reopen", () => {
    expect(stats([0.01, -0.02, 0.03, -0.01])).toEqual({ overValuedPct: 50, worstOverPct: 3, totalExcessPct: 4, meanCreditPct: 100.25 });
  });

  it("uses only closures that reopened before the case's close", () => {
    // 25 earlier closures where the close sat 1% above the reopen, then one case.
    const mk = (i: number, lastClose: number) => ({
      estimator: "prevu", symbol: "AAPL", close: i * 10, reopen: i * 10 + 5, hoursBeforeReopen: 24,
      target: 100, lastClose, estimate: { fair: 100, lower: 97, upper: 103 },
    });
    const cases = [...Array.from({ length: 25 }, (_, i) => mk(i, 101)), mk(100, 102)];
    const [h] = lenderAnalysis(cases);
    expect(h!.cases).toBe(6); // the first 20 lack history
    expect(h!.haircutRangePct).toEqual([1, 1]); // the close sat 1% above every past reopen
    expect(h!.frozen.overValuedPct).toBe(100);
    expect(h!.prevu.overValuedPct).toBe(0);
  });
});
