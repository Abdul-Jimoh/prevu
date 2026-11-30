import { createPublicClient, http, parseAbi, type Address } from "viem";
import { baseSepolia } from "viem/chains";
import deployment from "@/data/deployment.json";

export const SYMBOLS = ["AAPL", "AMZN", "GOOGL", "META", "MSFT", "MSTR", "NVDA", "SNDK", "SPCX", "TSLA"] as const;
export type Sym = (typeof SYMBOLS)[number];
export const D = deployment as unknown as {
  chainId: number; oracle: Address; usdc: Address; publisher: Address; vaultFrozenFeed: Address; vaultPrevu: Address;
} & Record<Sym, { token: Address; officialReplay: Address; prevuFair: Address; prevuLower: Address }>;

export const EXPLORER = "https://sepolia.basescan.org";
export const RPC = process.env.NEXT_PUBLIC_RPC ?? "https://sepolia.base.org";
export const client = createPublicClient({ chain: baseSepolia, transport: http(RPC, { batch: true }) });

export const ORACLE = parseAbi([
  "struct Estimate { int256 fair; int256 lower; int256 upper; uint64 asOf; uint64 publishedAt; }",
  "function latest(address token) view returns (Estimate e, uint80 round, uint8 regime, bool officialStale)",
  "function estimate(address token, uint80 round) view returns (Estimate e)",
]);
export const FEED = parseAbi([
  "function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)",
]);
export const VAULT = parseAbi(["function price() view returns (int256)", "function maxLtvBps() view returns (uint256)"]);

export const px = (v: bigint) => Number(v) / 1e8;
export const REGIMES = ["Open", "Closed", "Holiday"] as const;

export type Snapshot = {
  symbol: Sym; round: number; regime: (typeof REGIMES)[number];
  fair: number; lower: number; upper: number; asOf: number; publishedAt: number;
  official: number; officialAt: number;
};

/** One read per stock for the latest estimate and one for the official (replayed mainnet) round, batched. */
export async function snapshot(): Promise<Snapshot[]> {
  const calls = SYMBOLS.flatMap((s) => [
    { address: D.oracle, abi: ORACLE, functionName: "latest", args: [D[s].token] } as const,
    { address: D[s].officialReplay, abi: FEED, functionName: "latestRoundData" } as const,
  ]);
  const res = await client.multicall({ contracts: calls, allowFailure: false });
  return SYMBOLS.map((symbol, i) => {
    const [e, round, regime] = res[2 * i] as readonly [{ fair: bigint; lower: bigint; upper: bigint; asOf: bigint; publishedAt: bigint }, bigint, number, boolean];
    const o = res[2 * i + 1] as readonly [bigint, bigint, bigint, bigint, bigint];
    return {
      symbol, round: Number(round), regime: REGIMES[regime] ?? "Open",
      fair: px(e.fair), lower: px(e.lower), upper: px(e.upper), asOf: Number(e.asOf), publishedAt: Number(e.publishedAt),
      official: px(o[1]), officialAt: Number(o[3]),
    };
  });
}

/** The estimates published since `since` for one stock, newest first, at most `max` rounds back. */
export async function history(s: Sym, latestRound: number, since: number, max = 120) {
  const rounds = Array.from({ length: Math.min(max, latestRound) }, (_, i) => BigInt(latestRound - i));
  const res = await client.multicall({
    contracts: rounds.map((r) => ({ address: D.oracle, abi: ORACLE, functionName: "estimate", args: [D[s].token, r] }) as const),
    allowFailure: false,
  });
  return (res as { fair: bigint; lower: bigint; upper: bigint; asOf: bigint }[])
    .map((e) => ({ asOf: Number(e.asOf), fair: px(e.fair), lower: px(e.lower), upper: px(e.upper) }))
    .filter((e) => e.asOf >= since)
    .sort((a, b) => a.asOf - b.asOf);
}

/** What the two MSTR demo vaults price their collateral at right now; null when a vault refuses (fails closed). */
export async function vaultPrices() {
  const res = await client.multicall({
    contracts: [
      { address: D.vaultFrozenFeed, abi: VAULT, functionName: "price" },
      { address: D.vaultPrevu, abi: VAULT, functionName: "price" },
      { address: D.vaultPrevu, abi: VAULT, functionName: "maxLtvBps" },
    ],
  });
  // maxLtvBps() never reverts, so its failure means the read itself failed (viem marks every call failed when the RPC
  // request drops). Throw so the caller keeps its last good values, instead of showing both vaults as refusing.
  if (res[2]!.status !== "success") throw res[2]!.error;
  const val = (r: (typeof res)[number]) => (r.status === "success" ? px(r.result as bigint) : null);
  return { frozen: val(res[0]!), prevu: val(res[1]!), ltv: Number(res[2]!.result) / 1e4 };
}

export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
