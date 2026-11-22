import { describe, expect, it } from "vitest";
import { priceFromSqrt } from "../src/data/dex.js";

const Q96 = 2n ** 96n;

describe("priceFromSqrt", () => {
  it("prices a stock (8 decimals) quoted in USDC (6 decimals) whichever side it is on", () => {
    // $100 per stock: 100e6 USDC units per 1e8 stock units = 1 raw, so sqrtP = 2^96 either way round.
    expect(priceFromSqrt(Q96, { stockIs0: true, dec0: 8, dec1: 6 })).toBeCloseTo(100, 9);
    expect(priceFromSqrt(Q96, { stockIs0: false, dec0: 6, dec1: 8 })).toBeCloseTo(100, 9);
  });
  it("handles an 18-decimal quote", () => {
    // 0.05 WETH per stock: raw token1/token0 = 0.05e18 / 1e8 = 5e8, sqrt = 22360.679…
    const sqrtP = BigInt(Math.round(Math.sqrt(5e8) * 2 ** 48)) * 2n ** 48n;
    expect(priceFromSqrt(sqrtP, { stockIs0: true, dec0: 8, dec1: 18 })).toBeCloseTo(0.05, 9);
  });
});
