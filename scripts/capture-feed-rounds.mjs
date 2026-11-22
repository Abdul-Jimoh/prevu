// Snapshots every round of the Coinbase equity Chainlink feeds on Base into data/raw/feeds/<SYMBOL>.json.
// Reads phase 2 only: a phase 1 aggregator also served Aug 3–14 and overlaps phase 2, so looping all phases would
// double-count those days. Re-running fetches only rounds newer than the ones already saved.
// Usage: node scripts/capture-feed-rounds.mjs
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";

const RPC = process.env.RPC_URL ?? "https://mainnet.base.org";
const OUT = "data/raw/feeds";
const PHASE = 2n;
export const FEEDS = {
  AAPL: "0x787f13dEa48Db0897CbCDD985de77809D837F988",
  AMZN: "0x06A8E4b3aBB3B7543d8396FB2B763d22820cB295",
  GOOGL: "0x5bF49E0ffA937CE2FfF033c739aD7C634c4D34F2",
  META: "0x6526aE6797A76123638b863AeE4dD27Ba4E4b27D",
  MSFT: "0xeB10A6c9aa7E537aEd766C08c35Dae35B321b18c",
  MSTR: "0xB3cE282CD188b35DA0E38D8Bc7d58e33173D202a",
  NVDA: "0x04689a41629776563E6822F76f2e57D148d28513",
  SNDK: "0x388b0dC46C0Fb05A74BeE0994fa5b02c6Fcca2eA",
  SPCX: "0x6A634B235903C4ad6376892180d6fF8612e3Fa68",
  TSLA: "0xFaf869185383a24F8cb00e27BdA6b63B9905DCb4",
};
const SEL = {
  latestRoundData: "0xfeaf968c",
  getRoundData: "0x9a6fc8f5",
  phaseAggregators: "0xc1597304",
  decimals: "0x313ce567",
  description: "0x7284e416",
};

async function batch(calls) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(RPC, {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": "prevu-feeds/0.1" },
      body: JSON.stringify(calls.map((c, id) => ({ jsonrpc: "2.0", id, method: "eth_call", params: [c, "latest"] }))),
    }).catch((e) => ({ ok: false, status: e.message }));
    const body = res.ok ? await res.json().catch(() => null) : null;
    if (Array.isArray(body) && body.every((r) => "result" in r)) return body.sort((a, b) => a.id - b.id).map((r) => r.result);
    if (attempt >= 6) throw new Error(`eth_call batch failed: HTTP ${res.status} ${JSON.stringify(body)?.slice(0, 200)}`);
    await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
  }
}

const words = (hex) => Array.from({ length: (hex.length - 2) / 64 }, (_, i) => BigInt("0x" + hex.slice(2 + 64 * i, 66 + 64 * i)));
const signed = (v) => (v >> 255n ? v - (1n << 256n) : v);
const decodeRound = (hex) => {
  const [id, answer, startedAt, updatedAt] = words(hex);
  return { id: id.toString(), agg: Number(id & ((1n << 64n) - 1n)), answer: signed(answer).toString(), startedAt: Number(startedAt), updatedAt: Number(updatedAt) };
};
const decodeString = (hex) => {
  const w = words(hex);
  const len = Number(w[1]);
  return Buffer.from(hex.slice(2 + 128, 2 + 128 + len * 2), "hex").toString("utf8");
};

mkdirSync(OUT, { recursive: true });
for (const [symbol, proxy] of Object.entries(FEEDS)) {
  const file = `${OUT}/${symbol}.json`;
  const saved = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
  const [latestHex, aggHex, decHex, descHex] = await batch([
    { to: proxy, data: SEL.latestRoundData },
    { to: proxy, data: SEL.phaseAggregators + PHASE.toString(16).padStart(64, "0") },
    { to: proxy, data: SEL.decimals },
    { to: proxy, data: SEL.description },
  ]);
  const latest = decodeRound(latestHex);
  if (BigInt(latest.id) >> 64n !== PHASE) throw new Error(`${symbol}: proxy is on phase ${BigInt(latest.id) >> 64n}, expected ${PHASE}; update this script`);

  const have = new Map((saved?.rounds ?? []).map((r) => [r.agg, r]));
  const wanted = [];
  for (let n = 1; n <= latest.agg; n++) if (!have.has(n)) wanted.push(n);
  for (let i = 0; i < wanted.length; i += 20) {
    const ids = wanted.slice(i, i + 20);
    const results = await batch(ids.map((n) => ({ to: proxy, data: SEL.getRoundData + ((PHASE << 64n) | BigInt(n)).toString(16).padStart(64, "0") })));
    results.forEach((hex, k) => {
      const r = decodeRound(hex);
      if (r.agg !== ids[k] || r.updatedAt === 0) throw new Error(`${symbol}: round ${ids[k]} came back incomplete`);
      have.set(r.agg, r);
    });
  }
  const rounds = [...have.values()].sort((a, b) => a.agg - b.agg);
  for (let i = 1; i < rounds.length; i++) if (rounds[i].agg !== rounds[i - 1].agg + 1) throw new Error(`${symbol}: missing round after ${rounds[i - 1].agg}`);

  writeFileSync(file, JSON.stringify({
    symbol, proxy, phase: Number(PHASE), aggregator: "0x" + aggHex.slice(-40), decimals: Number(words(decHex)[0]),
    description: decodeString(descHex), rpc: RPC, capturedAt: new Date().toISOString(), rounds,
  }));
  console.log(`${symbol}: ${rounds.length} rounds (+${wanted.length}), ${new Date(rounds[0].updatedAt * 1000).toISOString()} .. ${new Date(rounds.at(-1).updatedAt * 1000).toISOString()}`);
}
