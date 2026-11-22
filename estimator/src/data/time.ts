// Block number → time on Base, without an RPC call per block.
// Base produced one block every 2 s from genesis until block 53,556,127 (2026-11-05 18:00:01 UTC), then one every
// 0.2 s. Block headers carry whole seconds, so after the switch five consecutive blocks share a timestamp.
// test/time.test.ts checks this against the timestamps recorded in every captured chunk header.

export const GENESIS_TS = 1686789347;
export const LAST_2S_BLOCK = 53_556_127;
const SWITCH_TS = GENESIS_TS + 2 * LAST_2S_BLOCK;

/** The block header's timestamp (whole seconds). */
export function blockTimestamp(block: number): number {
  if (block <= LAST_2S_BLOCK) return GENESIS_TS + 2 * block;
  return SWITCH_TS + Math.floor((block - LAST_2S_BLOCK) / 5);
}

/** Seconds with sub-second position inside a 0.2 s block, for ordering events within the same header second. */
export function blockTime(block: number): number {
  if (block <= LAST_2S_BLOCK) return GENESIS_TS + 2 * block;
  return SWITCH_TS + (block - LAST_2S_BLOCK) * 0.2;
}
