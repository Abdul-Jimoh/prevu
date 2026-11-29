import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  createPublicClient, createWalletClient, http, type Abi, type Account, type Address, type Chain, type PublicClient, type WalletClient,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { anvil, baseSepolia } from "viem/chains";
import { closedWindows } from "../data/calendar.js";
import { RAW, ROOT, SYMBOLS, type Symbol } from "../data/paths.js";
import { toFeedUnits, type LiveEstimate } from "./live.js";

export { toFeedUnits };

const abi = (name: string, file = `${name}.sol`) =>
  JSON.parse(readFileSync(join(ROOT, "contracts/out", file, `${name}.json`), "utf8")).abi as Abi;
export const ORACLE_ABI = abi("PrevuOracle");
export const REPLAY_ABI = abi("ReplayAggregator");

export type Deployment = {
  chainId: number; oracle: Address; usdc: Address; publisher: Address;
  vaultFrozenFeed: Address; vaultPrevu: Address;
} & Record<Symbol, { token: Address; officialReplay: Address; prevuFair: Address; prevuLower: Address }>;

export function loadDeployment(chainId: number): Deployment {
  return JSON.parse(readFileSync(join(ROOT, "contracts/deployments", `${chainId}.json`), "utf8"));
}

/** `signer` signs locally: the RPC node never holds the key (public RPCs refuse eth_sendTransaction anyway). */
export type Clients = { pub: PublicClient; wallet: WalletClient; chain: Chain; account: Address; signer: Account };

/** Clients for Base Sepolia or a local anvil. Refuses Base mainnet: the publisher is testnet-only. */
export function connect(rpc: string, privateKey: `0x${string}`, chainId: number): Clients {
  if (chainId === 8453) throw new Error("the publisher is testnet-only; refusing Base mainnet");
  const chain = chainId === 31337 ? anvil : chainId === 84532 ? baseSepolia : undefined;
  if (!chain) throw new Error(`unknown chain ${chainId}`);
  const account = privateKeyToAccount(privateKey);
  const transport = http(rpc);
  return {
    pub: createPublicClient({ chain, transport }) as PublicClient,
    wallet: createWalletClient({ chain, transport, account }),
    chain, account: account.address, signer: account,
  };
}

async function send(c: Clients, address: Address, abi: Abi, functionName: string, args: unknown[]) {
  const { request } = await c.pub.simulateContract({ address, abi, functionName, args, account: c.signer, chain: c.chain } as never);
  const hash = await c.wallet.writeContract(request as never);
  const r = await c.pub.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error(`${functionName} reverted: ${hash}`);
  return { hash, gas: r.gasUsed };
}

type Win = { close: bigint; reopen: bigint; holiday: boolean };

/** Appends the calendar's closed windows that come after the oracle's last one, up to `to`. */
export async function syncWindows(c: Clients, d: Deployment, from: number, to: number) {
  const n = (await c.pub.readContract({ address: d.oracle, abi: ORACLE_ABI, functionName: "windowCount" })) as bigint;
  let after = from;
  if (n > 0n) {
    const last = (await c.pub.readContract({ address: d.oracle, abi: ORACLE_ABI, functionName: "windowByIndex", args: [n - 1n] })) as Win;
    // After seeding, the oracle only accepts windows that start in the future.
    const now = Number((await c.pub.getBlock()).timestamp);
    const missed = closedWindows(Number(last.reopen), now).filter((w) => w.close >= Number(last.reopen) && w.close <= now);
    // A closure that already started can't be added any more; the adapters refuse to price until it has passed.
    // If one of them is still in progress, adding later windows now would restore the schedule horizon and let the
    // adapters treat the rest of that closure as open. Wait until it has ended.
    const ongoing = missed.find((w) => now < w.reopen);
    if (ongoing) {
      console.warn(`closure ${new Date(ongoing.close * 1000).toISOString()} is in progress but not on-chain; not syncing until it ends`);
      return { added: 0 };
    }
    if (missed.length) console.warn(`windows already started and can no longer be added: ${missed.map((w) => new Date(w.close * 1000).toISOString()).join(", ")}`);
    after = Math.max(after, Number(last.reopen), now + 1);
  }
  const ws = closedWindows(after, to).filter((w) => w.close >= after)
    .map((w) => ({ close: BigInt(w.close), reopen: BigInt(w.reopen), holiday: w.kind === "holiday" }));
  if (!ws.length) return { added: 0 };
  const tx = await send(c, d.oracle, ORACLE_ABI, "addWindows", [ws]);
  return { added: ws.length, ...tx };
}

/**
 * Replays recorded Base mainnet rounds into each stock's ReplayAggregator: rounds newer than the replay's latest and
 * not in the future, with their original answers and timestamps. A fresh replay starts at `since`.
 */
export async function replayRounds(c: Clients, d: Deployment, since: number, batch = 150) {
  const now = Number((await c.pub.getBlock()).timestamp);
  const out: Record<string, number> = {};
  for (const s of SYMBOLS) {
    const feed = d[s].officialReplay;
    const latest = (await c.pub.readContract({ address: feed, abi: REPLAY_ABI, functionName: "latestRound" })) as bigint;
    let lastT = since - 1;
    if (latest > 0n) {
      const r = (await c.pub.readContract({ address: feed, abi: REPLAY_ABI, functionName: "latestRoundData" })) as readonly bigint[];
      lastT = Number(r[3]);
    }
    const rec = JSON.parse(readFileSync(join(RAW, "feeds", `${s}.json`), "utf8")) as { rounds: { answer: string; updatedAt: number }[] };
    const todo = rec.rounds.filter((r) => r.updatedAt > lastT && r.updatedAt <= now);
    for (let i = 0; i < todo.length; i += batch) {
      const part = todo.slice(i, i + batch);
      await send(c, feed, REPLAY_ABI, "push", [part.map((r) => BigInt(r.answer)), part.map((r) => BigInt(r.updatedAt))]);
    }
    out[s] = todo.length;
  }
  return out;
}


/** Publishes each estimate unless the oracle already has one at or after its time. */
export async function publishEstimates(c: Clients, d: Deployment, estimates: LiveEstimate[], retryDelayMs = 5000) {
  const out: { symbol: Symbol; status: string; hash?: string }[] = [];
  for (const e of estimates) {
    // One stock's failure (RPC error, revert) must not stop the others. Public RPCs drop ~3% of requests, so try
    // twice; publishOne skips an estimate the oracle already has, so a retry after a lost receipt is harmless.
    for (let attempt = 1; ; attempt++) {
      try {
        out.push(await publishOne(c, d, e));
        break;
      } catch (err) {
        if (attempt < 2) { await new Promise((r) => setTimeout(r, retryDelayMs)); continue; }
        out.push({ symbol: e.symbol, status: `failed: ${(err instanceof Error ? err.message : String(err)).split("\n")[0]}` });
        break;
      }
    }
  }
  return out;
}

async function publishOne(c: Clients, d: Deployment, e: LiveEstimate): Promise<{ symbol: Symbol; status: string; hash?: string }> {
  const token = d[e.symbol].token;
  const asset = (await c.pub.readContract({ address: d.oracle, abi: ORACLE_ABI, functionName: "assets", args: [token] })) as readonly [Address, bigint];
  if (asset[1] > 0n) {
    const prev = (await c.pub.readContract({ address: d.oracle, abi: ORACLE_ABI, functionName: "estimate", args: [token, asset[1]] })) as { asOf: bigint };
    if (Number(prev.asOf) >= e.asOf) return { symbol: e.symbol, status: "skipped: oracle already has a newer estimate" };
  }
  const u = toFeedUnits(e.estimate);
  const tx = await send(c, d.oracle, ORACLE_ABI, "publish", [token, u.fair, u.lower, u.upper, BigInt(e.asOf)]);
  return { symbol: e.symbol, status: "published", hash: tx.hash };
}
