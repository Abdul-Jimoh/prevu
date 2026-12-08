import { describe, expect, it } from "vitest";
import { closedLookup, closedWindows, etToUnix } from "../src/data/calendar.js";

const utc = (s: string) => Date.parse(s) / 1000;

describe("closed windows", () => {
  const ws = closedWindows(utc("2026-08-01T00:00:00Z"), utc("2026-12-31T00:00:00Z"));
  const at = (reopen: string) => ws.find((w) => w.reopen === utc(reopen));

  it("converts New York wall time across daylight saving", () => {
    expect(etToUnix("2026-10-30", 20)).toBe(utc("2026-10-31T00:00:00Z")); // EDT
    expect(etToUnix("2026-11-01", 20)).toBe(utc("2026-11-02T01:00:00Z")); // EST
  });

  it("runs Fri 20:00 ET to Sun 20:00 ET, including the weekend daylight saving ends", () => {
    const w = at("2026-11-02T01:00:00Z")!;
    expect(w.close).toBe(utc("2026-10-31T00:00:00Z"));
    expect(w.kind).toBe("weekend");
    expect(w.days).toEqual(["2026-10-31", "2026-11-01"]);
  });

  it("extends through Labor Day to Mon 20:00 ET, as the feeds did", () => {
    const w = at("2026-09-08T00:00:00Z")!;
    expect(w.close).toBe(utc("2026-09-05T00:00:00Z"));
    expect(w.kind).toBe("holiday");
  });

  it("closes Thanksgiving on its own: Wed 20:00 ET to Thu 20:00 ET", () => {
    const w = at("2026-11-27T01:00:00Z")!;
    expect(w.close).toBe(utc("2026-11-26T01:00:00Z"));
    expect(w.days).toEqual(["2026-11-26"]);
  });

  it("carries into 2027: New Year's and Good Friday extend their weekends", () => {
    const ws27 = closedWindows(utc("2026-12-01T00:00:00Z"), utc("2027-12-31T00:00:00Z"));
    const find = (reopen: string) => ws27.find((w) => w.reopen === utc(reopen));
    expect(find("2026-12-28T01:00:00Z")!.close).toBe(utc("2026-12-25T01:00:00Z")); // Christmas: Thu 20:00 ET
    expect(find("2027-01-04T01:00:00Z")!.close).toBe(utc("2027-01-01T01:00:00Z")); // New Year's Day (Fri)
    expect(find("2027-03-29T00:00:00Z")!.close).toBe(utc("2027-03-26T00:00:00Z")); // Good Friday, EDT
    expect(find("2027-07-06T00:00:00Z")!.close).toBe(utc("2027-07-03T00:00:00Z")); // July 4 observed Mon Jul 5
    expect(() => closedWindows(utc("2027-12-01T00:00:00Z"), utc("2028-01-05T00:00:00Z"))).toThrow(/2027-12-31/);
  });

  it("looks up the window containing a time", () => {
    const lookup = closedLookup(utc("2026-08-01T00:00:00Z"), utc("2026-12-01T00:00:00Z"));
    expect(lookup(utc("2026-11-21T12:00:00Z"))?.reopen).toBe(utc("2026-11-23T01:00:00Z"));
    expect(lookup(utc("2026-11-20T12:00:00Z"))).toBeUndefined(); // Friday, market open
    expect(lookup(utc("2026-11-23T01:00:00Z"))).toBeUndefined(); // the reopen instant itself is open
  });
});

describe("the model's closed-market lookup", () => {
  it("agrees with windowAt every hour from Dec 2026 to the end of 2027, so pool vetting and volatility skip every closure", async () => {
    const { isClosed } = await import("../src/model/signals.js");
    const { windowAt } = await import("../src/data/calendar.js");
    let closed = 0;
    for (let t = utc("2026-12-01T00:00:00Z"); t < utc("2027-12-20T00:00:00Z"); t += 3600) {
      expect(isClosed(t)?.reopen, new Date(t * 1000).toISOString()).toBe(windowAt(t)?.reopen);
      if (isClosed(t)) closed++;
    }
    expect(closed).toBeGreaterThan(2500); // weekends and holidays are about 30% of the hours
  });
});
