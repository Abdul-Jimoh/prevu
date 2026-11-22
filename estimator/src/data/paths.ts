import { fileURLToPath } from "node:url";
import { join } from "node:path";

/** Repo root, so loaders work from any working directory. */
export const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
export const RAW = process.env.PREVU_RAW ?? join(ROOT, "data/raw");
export const DERIVED = process.env.PREVU_DERIVED ?? join(ROOT, "data/derived");

export const SYMBOLS = ["AAPL", "AMZN", "GOOGL", "META", "MSFT", "MSTR", "NVDA", "SNDK", "SPCX", "TSLA"] as const;
export type Symbol = (typeof SYMBOLS)[number];

/** The Base token address of each stock (Coinbase API, `/v1/tokenized-stocks`). */
export const TOKENS: Record<Symbol, string> = {
  AAPL: "0xb200000000000000000000c2e324d24d7eecd1fb",
  AMZN: "0xb200000000000000000000d9192b6b456483c2e8",
  GOOGL: "0xb2000000000000000000002d0ba3164cc74f58b7",
  META: "0xb2000000000000000000008bc8786b856e61707c",
  MSFT: "0xb200000000000000000000ab99cfa739e253872b",
  MSTR: "0xb2000000000000000000004884b426556b92883d",
  NVDA: "0xb20000000000000000000078ee7ce2fe4908108c",
  SNDK: "0xb200000000000000000000397293cb8cda9a10c5",
  SPCX: "0xb2000000000000000000007b9fcbd005511acbd5",
  TSLA: "0xb2000000000000000000001e800a7f5189430cd0",
};
