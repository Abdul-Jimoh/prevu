/** A time-ordered series with an as-of cut, so an estimate at time t can only see data from before t. */
export class Series<T extends { t: number }> {
  readonly rows: readonly T[];
  constructor(rows: T[]) {
    for (let i = 1; i < rows.length; i++) if (rows[i]!.t < rows[i - 1]!.t) throw new Error("series not sorted by time");
    this.rows = rows;
  }
  /** Index of the first row with t >= time. */
  private bound(time: number): number {
    let lo = 0, hi = this.rows.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.rows[mid]!.t < time) lo = mid + 1; else hi = mid;
    }
    return lo;
  }
  /** The last row strictly before time. */
  lastBefore(time: number): T | undefined {
    return this.rows[this.bound(time) - 1];
  }
  /** The first row at or after time. */
  firstAtOrAfter(time: number): T | undefined {
    return this.rows[this.bound(time)];
  }
  /** Rows with from <= t < to. */
  between(from: number, to: number): T[] {
    return this.rows.slice(this.bound(from), this.bound(to));
  }
}
