# Prevu

**A safe price for tokenized stocks while Wall Street is closed.** Base's stock tokens trade all weekend, but their
official price feeds stop at Friday's close. Every 30 minutes until the reopen, Prevu publishes a safe value for each
stock: a Chainlink-compatible price a lending app can value collateral at. Testnet build on Base Sepolia, using real
recorded Base mainnet prices.

Live site: **LINK_AFTER_DEPLOY**

![Prevu home page](docs/img/home.png)

## Judge route (about 5 minutes, no wallet needed)

1. **Home**: the problem in one example (switch between the two apps), how Prevu works, and a replay of the live
   closures. Drag across the chart: the sentence underneath says what a lender on each price would have counted.
2. **Live**: all ten stocks read straight from Base Sepolia in your browser: official feed, Prevu's estimate, safe
   range and what lenders read. While the US market is closed the two columns split.
3. **Proof**: the backtest over every closure since the tokens launched, the lender comparison, both live closures
   scored stock by stock, the method, and what isn't proven yet.
4. **Developers**: the one-address integration, what the feed returns and when it refuses, and every contract address
   to check on Basescan.
5. **Check it on-chain**: the [Prevu oracle](https://sepolia.basescan.org/address/0x3d0D3348f77D1572F5b09b5f601a03E56B659D41#readContract)
   (`latest(token)`) and the two demo vaults, [on the official price](https://sepolia.basescan.org/address/0x355CEaC2807af299ad9bd1C0cadC0c8279B13B92#readContract)
   and [on Prevu](https://sepolia.basescan.org/address/0xA0c521f5Eb97F98d3d57F008B74bC65Dc4c5EF11#readContract) (`price()`).

| A real closure, replayed | What a lender would have over-valued |
|---|---|
| ![Replay of Sandisk over a closure](docs/img/replay.png) | ![Lender comparison](docs/img/lender.png) |

![Live board at night](docs/img/live.png)

## The problem

Coinbase's tokenized stocks on Base (AAPL, AMZN, GOOGL, META, MSFT, MSTR, NVDA, SNDK, SPCX, TSLA) trade around the
clock on Base exchanges. Their Chainlink feeds run 24/5 and hold the last close through weekends and holidays. A
lending app that accepts the tokens as collateral has three poor choices today:

- **Trust the frozen price.** If the stock falls over the weekend, the app keeps lending against the old price.
- **Cut it by a fixed weekend discount.** Blunt: too much on calm weekends, too little on bad ones.
- **Stop lending until Monday.** Safe, but the collateral is idle for two days in seven.

## What Prevu does

- **Estimates.** While the market is closed, an off-chain estimator combines what still trades: the token's own swaps
  on vetted Base DEX pools, the same stock's 24/7 perpetual future on trade.xyz (Hyperliquid), and the last official
  close. Each source is weighted by its past accuracy at the same distance from the reopen.
- **A safe range.** Around the estimate, a band built from the estimator's past errors at that distance from the
  reopen, widened when the sources disagree, fitted to hold 90% of reopens. Its lower edge is the **safe value**.
- **On-chain.** A publisher posts the estimate, band and timestamps to the `PrevuOracle` every 30 minutes. The oracle
  holds the NYSE calendar, so the chain decides whether the market is open.
- **A feed lenders already know.** `PrevuAggregator` implements Chainlink's `AggregatorV3Interface`. While the market
  is open it passes the official price through. While it is closed it returns the safe value. With no fresh estimate
  (more than 3 hours old) it reverts, so the lender pauses instead of guessing.

## Results

All numbers come from this repository's own runs over recorded data (`estimator/results/`).

**Backtest:** 16 closures (weekends and holidays, Aug 7 to Nov 22, 2026) × 10 stocks = 160 cases per horizon. Each
estimate uses only data available at that moment. Errors are against the first official price after the reopen.

| Before reopen | Cases | Prevu typical error | Frozen typical error | Prevu closer | Reopen inside band | Reopen below safe value | Band width |
|---|---|---|---|---|---|---|---|
| 47 h | 160 | 0.41% | 0.47% | 61% | 87% | 4.4% | 5.9% |
| 42 h | 160 | 0.42% | 0.47% | 53% | 89% | 3.1% | 6.2% |
| 36 h | 160 | 0.41% | 0.47% | 51% | 86% | 4.4% | 6.0% |
| 24 h | 160 | 0.36% | 0.47% | 56% | 84% | 4.4% | 6.0% |
| 12 h | 160 | 0.39% | 0.47% | 59% | 86% | 1.9% | 5.6% |
| 6 h | 160 | 0.30% | 0.47% | 62% | 88% | 1.3% | 5.7% |
| 1 h | 160 | 0.22% | 0.47% | 73% | 94% | 0.0% | 5.3% |
| 3 min | 160 | 0.20% | 0.47% | 77% | 97% | 1.9% | 5.1% |

**For a lender:** how often each policy valued collateral above where the stock reopened, over the same closures. The
fixed discount and Prevu's band are both set walk-forward from earlier closures only, so the first 20 cases are
skipped for all three (140 cases per horizon). Credit given is the average collateral value as a share of the reopen
value.

| Before reopen | Over-valued: frozen | Over-valued: fixed discount | Over-valued: Prevu safe value | Credit given: frozen / discount / Prevu |
|---|---|---|---|---|
| 47 h | 32.14% | 13.57% | 5% | 99.72% / 98.69% / 97.55% |
| 24 h | 32.14% | 13.57% | 5% | 99.72% / 98.69% / 97.29% |
| 12 h | 32.14% | 13.57% | 2.14% | 99.72% / 98.69% / 97.75% |
| 1 h | 32.14% | 13.57% | 0% | 99.72% / 98.69% / 97.9% |

The trade-off: Prevu gives about one percentage point less credit than the fixed discount, and over-values collateral
a third as often.

**Live on Base Sepolia,** with the model's code fixed before either closure began. Every estimate was posted on-chain
as it was made, then scored after the reopen.

| Closure | Estimates | Reopen inside band | Closer than frozen | Typical error, Prevu vs frozen |
|---|---|---|---|---|
| Thanksgiving 2026 (Nov 25 – 26) | 338 | 100% | 81% | 0.15% vs 0.42% |
| Weekend of Nov 27 – 29 | 934 | 100% | 47% | 1.00% vs 1.04% |

The weekend was a mixed result: more than a day before the reopen the estimate was closer than the frozen price only
25% of the time, and in the last 12 hours 89% of the time. The safe value stayed below every reopen in both closures.

## What isn't proven yet

- **Small samples.** 16 backtest closures and 2 live ones. A 100% hit rate over two closures says the band held, not
  that it is right-sized.
- **No market-wide shock yet.** The largest move so far was Sandisk's 4.7% over the weekend of Nov 27, inside its band
  (about 15% wide).
- **Early in a weekend the estimate adds little.** Far from the reopen it is only slightly better than the frozen
  price; the safe value is what protects the lender.
- **One publisher.** A testnet key posts every estimate. Production needs several independent publishers and a signed
  data trail.
- **Testnet tokens.** The vault's tokens are test stand-ins; the official feeds on Sepolia replay Base mainnet's
  Chainlink rounds with their original values and times.

## Integrate

```solidity
AggregatorV3Interface feed = AggregatorV3Interface(PREVU_MSTR_FEED); // was the official MSTR feed
(, int256 price,, uint256 updatedAt,) = feed.latestRoundData();      // 8 decimals; reverts when no safe price exists
```

Addresses for all ten stocks, the revert reasons and a viem example are on the Developers page and in
[`contracts/deployments/84532.json`](contracts/deployments/84532.json).

## Run it

Built and tested with Node 26, pnpm 10 and Foundry 1.8.

```sh
pnpm install
pnpm contracts:setup && pnpm contracts:test   # 45 Solidity tests, unit and fuzz
pnpm test                                     # estimator tests
pnpm --filter @prevu/site dev                 # the site on localhost:3000, reads Base Sepolia directly
```

To rerun the backtest, put the raw data snapshot in `data/raw/` (check it with `node scripts/data-manifest.mjs
--check`), then run `pnpm backtest` and `pnpm --filter @prevu/estimator exec tsx src/analysis/lender.ts`. Hyperliquid
doesn't serve old trade history, so the snapshot holds copies captured during the build. The repository map is in
[AGENTS.md](AGENTS.md).

## Scope

Prevu publishes estimates. It does not offer trading or lending. Base's tokenized stocks are offered only to people
outside the United States. Prevu is independent and not affiliated with or endorsed by Base, Coinbase, Chainlink,
Hyperliquid or the companies whose stocks are mentioned; company logos on the site identify the stocks only. Estimates
are not investment advice.

## Licence

MIT
