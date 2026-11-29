// Company names as the Base mainnet token contracts report them (name()), read 2026-11-29.
export const STOCKS: Record<string, string> = {
  AAPL: "Apple", AMZN: "Amazon", GOOGL: "Alphabet", META: "Meta Platforms", MSFT: "Microsoft",
  MSTR: "Strategy", NVDA: "NVIDIA", SNDK: "Sandisk", SPCX: "SpaceX", TSLA: "Tesla",
};
export const named = (s: string) => `${STOCKS[s] ?? s} (${s})`;
