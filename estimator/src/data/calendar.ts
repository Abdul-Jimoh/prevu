// When the official feeds are frozen.
// The Coinbase equity feeds follow the 24/5 session: they update from Sun 20:00 ET (overnight session) through
// Fri 20:00 ET (end of after-hours). Phase 0 found every weekend's first round at Sun 20:00 ET, and Labor Day's at
// Mon 20:00 ET. So each non-trading day D is closed from 20:00 ET the evening before D until 20:00 ET on D, and
// consecutive closed days merge into one window.

/** NYSE full-day holidays in 2026 and 2027 (nyse.com/markets/hours-calendars). Extend before using later dates. */
export const NYSE_HOLIDAYS = new Set([
  "2026-01-01", "2026-01-19", "2026-02-16", "2026-04-03", "2026-05-25", "2026-06-19", "2026-07-03",
  "2026-09-07", "2026-11-26", "2026-12-25",
  "2027-01-01", "2027-01-18", "2027-02-15", "2027-03-26", "2027-05-31", "2027-06-18", "2027-07-05",
  "2027-09-06", "2027-11-25", "2027-12-24",
]);
/** The last ET date the holiday list covers. */
export const CALENDAR_END = "2027-12-31";

/**
 * NYSE early closes (13:00 ET). Observed on 2026-11-27: the feeds kept updating after 13:00 ET (the last round,
 * across all ten stocks, at 15:02 ET), then had no round until Sun 20:00 ET. On normal Fridays rounds run to about
 * 19:59 ET. So windows still start at 20:00 ET: the oracle never calls the market closed while the feeds update,
 * and between the last round and 20:00 ET lenders read the official price, as in any quiet hour.
 */
export const NYSE_EARLY_CLOSES = new Set(["2026-11-27", "2026-12-24", "2027-11-26"]);

export type ClosedWindow = {
  /** Unix seconds: the feeds stop at this time. */
  close: number;
  /** Unix seconds: the first round after the window is expected at this time. */
  reopen: number;
  /** "weekend", or "holiday" when the window includes a weekday holiday. */
  kind: "weekend" | "holiday";
  /** ET calendar days (YYYY-MM-DD) that are closed in this window. */
  days: string[];
};

const etParts = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York", hourCycle: "h23",
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
});

function etFields(unix: number) {
  const p = Object.fromEntries(etParts.formatToParts(new Date(unix * 1000)).map((x) => [x.type, x.value]));
  return { y: +p.year!, m: +p.month!, d: +p.day!, h: +p.hour!, min: +p.minute!, s: +p.second! };
}

/** Unix seconds for a wall-clock time in New York (handles EDT/EST). */
export function etToUnix(date: string, hour: number, minute = 0): number {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const guess = Date.UTC(y, m - 1, d, hour, minute) / 1000;
  // The New York offset is -4 h or -5 h; correct the guess by the offset observed at it, twice to settle on DST days.
  let t = guess + 5 * 3600;
  for (let i = 0; i < 2; i++) {
    const f = etFields(t);
    const asUtc = Date.UTC(f.y, f.m - 1, f.d, f.h, f.min, f.s) / 1000;
    t += guess - asUtc;
  }
  return t;
}

/** The ET calendar date (YYYY-MM-DD) of a unix time. */
export function etDate(unix: number): string {
  const f = etFields(unix);
  return `${f.y}-${String(f.m).padStart(2, "0")}-${String(f.d).padStart(2, "0")}`;
}

function addDays(date: string, n: number): string {
  const t = new Date(date + "T12:00:00Z");
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

export function isTradingDay(date: string): boolean {
  const dow = new Date(date + "T12:00:00Z").getUTCDay();
  return dow !== 0 && dow !== 6 && !NYSE_HOLIDAYS.has(date);
}

/** Closed windows whose reopen falls in [from, to] (unix seconds). */
export function closedWindows(from: number, to: number): ClosedWindow[] {
  if (etDate(to) > CALENDAR_END) throw new Error(`calendar covers dates up to ${CALENDAR_END} only; add later NYSE holidays first`);
  const out: ClosedWindow[] = [];
  let day = addDays(etDate(from), -7);
  const last = addDays(etDate(to), 7);
  while (day <= last) {
    if (isTradingDay(day)) { day = addDays(day, 1); continue; }
    const days: string[] = [];
    while (!isTradingDay(day)) { days.push(day); day = addDays(day, 1); }
    const w: ClosedWindow = {
      close: etToUnix(addDays(days[0]!, -1), 20),
      reopen: etToUnix(days.at(-1)!, 20),
      kind: days.some((x) => NYSE_HOLIDAYS.has(x)) ? "holiday" : "weekend",
      days,
    };
    if (w.reopen >= from && w.reopen <= to) out.push(w);
  }
  return out;
}

/** The closed window containing time t, if any. */
export function windowAt(t: number): ClosedWindow | undefined {
  return closedWindows(t - 6 * 86400, t + 6 * 86400).find((w) => t >= w.close && t < w.reopen);
}

/** A fast lookup over [from, to]: returns the closed window containing t, if any. */
export function closedLookup(from: number, to: number): (t: number) => ClosedWindow | undefined {
  const ws = closedWindows(from, to + 7 * 86400);
  return (t) => {
    let lo = 0, hi = ws.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (ws[mid]!.reopen <= t) lo = mid + 1; else hi = mid; }
    const w = ws[lo];
    return w && t >= w.close ? w : undefined;
  };
}
