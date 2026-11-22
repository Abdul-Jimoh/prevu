import { describe, expect, it } from "vitest";
import { Series } from "../src/data/series.js";

describe("Series", () => {
  const s = new Series([10, 20, 20, 30].map((t, i) => ({ t, i })));
  it("never returns a row at or after the cut", () => {
    expect(s.lastBefore(20)?.t).toBe(10);
    expect(s.lastBefore(21)?.i).toBe(2);
    expect(s.lastBefore(10)).toBeUndefined();
    expect(s.between(10, 30).map((r) => r.i)).toEqual([0, 1, 2]);
    expect(s.firstAtOrAfter(20)?.i).toBe(1);
  });
  it("rejects unsorted input", () => {
    expect(() => new Series([{ t: 2 }, { t: 1 }])).toThrow();
  });
});
