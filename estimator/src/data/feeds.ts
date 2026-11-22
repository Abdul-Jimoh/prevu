import { readFileSync } from "node:fs";
import { join } from "node:path";
import { RAW, type Symbol } from "./paths.js";
import { Series } from "./series.js";

/** One Chainlink round. `t` is the round's `updatedAt`; `price` is the answer in USD. */
export type Round = { t: number; price: number; round: number };

/** Every phase 2 round of a feed, from data/raw/feeds (scripts/capture-feed-rounds.mjs). */
export function loadFeed(symbol: Symbol): Series<Round> {
  const j = JSON.parse(readFileSync(join(RAW, "feeds", `${symbol}.json`), "utf8"));
  const scale = 10 ** j.decimals;
  const rows: Round[] = j.rounds.map((r: { agg: number; answer: string; updatedAt: number }) => ({
    t: r.updatedAt, price: Number(r.answer) / scale, round: r.agg,
  }));
  // Rounds are stored by round number; updatedAt is monotonic for a single aggregator, which the Series checks.
  return new Series(rows);
}
