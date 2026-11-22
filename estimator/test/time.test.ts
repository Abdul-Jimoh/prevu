import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { RAW } from "../src/data/paths.js";
import { blockTime, blockTimestamp, LAST_2S_BLOCK } from "../src/data/time.js";

describe("block time", () => {
  it("matches the two RPC-read anchor blocks", () => {
    expect(blockTimestamp(51_096_387)).toBe(Date.UTC(2026, 8, 9, 19, 28, 41) / 1000);
    expect(blockTimestamp(LAST_2S_BLOCK)).toBe(Date.UTC(2026, 10, 5, 18, 0, 1) / 1000);
    // Five 0.2 s blocks share each header second after the switch.
    expect([1, 4, 5, 10].map((k) => blockTimestamp(LAST_2S_BLOCK + k) - blockTimestamp(LAST_2S_BLOCK))).toEqual([0, 0, 1, 2]);
    expect(blockTime(LAST_2S_BLOCK + 3)).toBeCloseTo(blockTime(LAST_2S_BLOCK) + 0.6);
  });

  const dirs = existsSync(RAW) ? readdirSync(RAW).filter((d) => d.startsWith("swaps")) : [];
  it.skipIf(!dirs.length)("matches the RPC timestamps recorded in every captured chunk header", { timeout: 60_000 }, () => {
    let checked = 0;
    for (const d of dirs) {
      for (const f of readdirSync(join(RAW, d)).filter((x) => x.endsWith(".jsonl.gz"))) {
        const buf = gunzipSync(readFileSync(join(RAW, d, f)));
        const h = JSON.parse(buf.subarray(0, buf.indexOf(10)).toString());
        expect(blockTimestamp(h.fromBlock), `${d}/${f} from`).toBe(h.fromTs);
        expect(blockTimestamp(h.toBlock), `${d}/${f} to`).toBe(h.toTs);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(100);
  });
});
