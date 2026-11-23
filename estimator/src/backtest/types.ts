import type { ClosedWindow } from "../data/calendar.js";
import type { Round } from "../data/feeds.js";
import type { Symbol } from "../data/paths.js";
import type { Snapshot } from "./snapshot.js";

/** A fair value with a band, all in USD per token. A point estimate has lower = fair = upper. */
export type Estimate = { fair: number; lower: number; upper: number };

export type Context = {
  symbol: Symbol;
  /** The window the market is closed in. */
  window: ClosedWindow;
  /** The last official round before the window closed: the "Friday close" that lenders see all weekend. */
  lastClose: Round;
  /** Everything known at the estimate time. */
  data: Snapshot;
};

/** A past case with its known outcome, for walk-forward fitting. */
export type TrainingCase = { ctx: Context; hoursBeforeReopen: number; target: number };

export interface Estimator {
  name: string;
  description: string;
  /**
   * Optional walk-forward fit. Before each closed window the harness passes every case whose reopen came before
   * that window closed, so parameters never use the outcome being predicted.
   */
  train?(past: TrainingCase[]): void;
  /** Returns undefined when it has no estimate; the harness counts those separately. */
  estimate(ctx: Context): Estimate | undefined;
}
