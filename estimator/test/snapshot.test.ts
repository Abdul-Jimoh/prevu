// Look-ahead guards for every path an estimator can read: feed rounds, DEX trades, perp and BTC candles, USD rates.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import type { Sources } from "../src/backtest/snapshot.js";
import type { Candle } from "../src/data/hl.js";
import { Series } from "../src/data/series.js";

const H = 3600;
const T0 = Date.UTC(2026, 10, 14, 12) / 1000; // a Saturday noon UTC
// Hourly candles opening at T0, T0+1h, T0+2h with closes 101, 102, 103.
const raw = [0, 1, 2].map((k) => ({ t: (T0 + k * H) * 1000, T: (T0 + (k + 1) * H) * 1000 - 1, o: String(100 + k), c: String(101 + k), h: "0", l: "0", v: "1", i: "1h" }));

let dir: string;
let hl: typeof import("../src/data/hl.js");
let usdMod: typeof import("../src/data/usd.js");
let snap: typeof import("../src/backtest/snapshot.js");
let SYMBOLS: readonly string[];

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "prevu-raw-"));
  mkdirSync(join(dir, "hl"));
  for (const coin of ["xyz_NVDA", "BTC", "ETH"]) writeFileSync(join(dir, "hl", `${coin}_1h.json`), JSON.stringify({ candles: raw }));
  process.env.PREVU_RAW = dir; // read when paths.ts is first imported, so every src import below is dynamic
  SYMBOLS = (await import("../src/data/paths.js")).SYMBOLS;
  hl = await import("../src/data/hl.js");
  usdMod = await import("../src/data/usd.js");
  snap = await import("../src/backtest/snapshot.js");
});

describe("candle timing", () => {
  it("keys each candle by its close, not its open", () => {
    const s = hl.loadCandles("xyz:NVDA", "1h");
    expect(s.rows.map((c) => c.t)).toEqual([T0 + H, T0 + 2 * H, T0 + 3 * H]);
    // Half-way through the second candle only the first has finished.
    expect(s.lastBefore(T0 + 1.5 * H)?.close).toBe(101);
  });
});

describe("Snapshot", () => {
  function sources(): Sources {
    const perp = hl.loadCandles("xyz:NVDA", "1h");
    const empty = new Series<never>([]);
    return {
      feeds: Object.fromEntries(SYMBOLS.map((s) => [s, empty])),
      dex: Object.fromEntries(SYMBOLS.map((s) => [s, empty])),
      perps: Object.fromEntries(SYMBOLS.map((s) => [s, s === "NVDA" ? perp : empty])),
      usd: new usdMod.UsdConverter(),
      btc: hl.loadCandles("BTC", "1h"),
    } as unknown as Sources;
  }

  it("shows perp and BTC candles only once they have closed before asOf", () => {
    for (const asOf of [T0 + H, T0 + 1.5 * H, T0 + 2 * H, T0 + 3 * H + 1]) {
      const s = new snap.Snapshot(sources(), asOf);
      for (const c of [...s.perp("NVDA", 0), ...s.btc(0)] as Candle[]) expect(c.t).toBeLessThan(asOf);
    }
    const s = new snap.Snapshot(sources(), T0 + 2 * H); // the second candle closes exactly at asOf: not visible
    expect(s.perp("NVDA", 0).map((c) => c.close)).toEqual([101]);
    expect(s.btc(0).map((c) => c.close)).toEqual([101]);
  });

  it("converts ETH and BTC with the last rate that closed before the trade", () => {
    const usd = new usdMod.UsdConverter();
    expect(usd.rate("BTC", T0 + 1.5 * H)).toBe(101);
    expect(usd.rate("ETH", T0 + 2 * H)).toBe(101); // the candle closing at exactly t is not used
    expect(usd.rate("ETH", T0 + 2 * H + 1)).toBe(102);
    expect(usd.rate("BTC", T0 + H)).toBeUndefined(); // nothing had closed yet
    expect(usd.rate("USD", 0)).toBe(1);
  });
});
