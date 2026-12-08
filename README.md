# Prevu

**A safe price for tokenized stocks while Wall Street is closed.** Base's stock tokens trade all weekend, but their
official price feeds stop at Friday's close. Every 30 minutes until the reopen, Prevu publishes a safe value for each
stock: a Chainlink-compatible price a lending app can value collateral at. Testnet build on Base Sepolia, using real
recorded Base mainnet prices.

Live site: **[prevu.site](https://www.prevu.site/)** · Demo video (2:30): **[YouTube](https://youtu.be/AQg54P3sXTk)**

![Prevu home page](docs/img/home.png)

## Judge route (about 5 minutes, no wallet needed)

1. **Home**: the problem in one example (switch between the two apps), how Prevu works, and a replay of the live
   closures. Drag across the chart: the sentence underneath says what a lender on each price would have counted.
2. **Live**: all ten stocks read straight from Base Sepolia in your browser: official feed, Prevu's estimate, safe
   range and what lenders read. While the US market is closed the two columns split.
3. **Proof**: the backtest over every closure since the tokens launched, the lender comparison, all three live closures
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
  reopen, widened when the sources disagree, fitted to hold 90% of reopens. Its lower edge is the **safe value**, which
  never sits above the lowest live price: if one source shows a crash, the safe value follows it down.
- **On-chain.** A publisher posts the estimate, band and timestamps to the `PrevuOracle` every 30 minutes. The oracle
  holds the NYSE calendar, so the chain decides whether the market is open.
- **A feed lenders already know.** `PrevuAggregator` implements Chainlink's `AggregatorV3Interface`. While the market
  is open it passes the official price through. While it is closed it returns the safe value. With no fresh estimate
  (more than 3 hours old) it reverts, so the lender pauses instead of guessing.

## Results

- **Backtest, 18 closures × 10 stocks:** a day before the reopen, the frozen official price over-valued collateral 30%
  of the time; Prevu's safe value 4.7%, about as often as a strict fixed discount, while lending slightly more. 12 hours
  out 1.9%, 1 hour out 0%.
- **Live, 3 closures on Base Sepolia:** the safe value never sat above where a stock reopened. Over the weekend of
  Dec 4 the estimate was closer to the reopen than the frozen price 70% of the time (0.56% typical error against 0.99%).
- **Limits:** small samples, no market-wide shock yet, one testnet key ([below](#what-isnt-proven-yet)).

All numbers come from this repository's own runs over recorded data (`estimator/results/`).

**Backtest:** 18 closures (weekends and holidays, Aug 7 to Nov 29, 2026) × 10 stocks. Each estimate uses only
data available at that moment, and the model's weights and band are fitted only on earlier closures. Errors are
against the first official price after the reopen.

| Before reopen | Cases | Prevu typical error | Frozen typical error | Prevu closer | Reopen inside band | Reopen below safe value | Band width |
|---|---|---|---|---|---|---|---|
| 47 h | 170 | 0.44% | 0.49% | 61% | 88% | 4.1% | 6.0% |
| 42 h | 170 | 0.43% | 0.49% | 49% | 90% | 2.9% | 6.3% |
| 36 h | 170 | 0.44% | 0.49% | 48% | 87% | 4.1% | 6.1% |
| 24 h | 170 | 0.39% | 0.49% | 52% | 85% | 4.1% | 6.2% |
| 12 h | 180 | 0.39% | 0.47% | 57% | 88% | 1.7% | 5.7% |
| 6 h | 180 | 0.30% | 0.47% | 59% | 89% | 1.1% | 5.8% |
| 1 h | 180 | 0.24% | 0.47% | 69% | 94% | 0.0% | 5.1% |
| 3 min | 180 | 0.20% | 0.47% | 73% | 97% | 1.7% | 4.9% |

The first closures had no Base exchange data and little history, so their bands started wide. Over the
13 closures from Sep 11, when the band is fitted on past closures, it falls short of its 90% target far from
the reopen:

| Before reopen | Cases | Prevu typical error | Frozen typical error | Prevu closer | Reopen inside band | Reopen below safe value | Band width |
|---|---|---|---|---|---|---|---|
| 47 h | 120 | 0.59% | 0.61% | 60% | 83% | 5.8% | 3.4% |
| 42 h | 120 | 0.59% | 0.61% | 50% | 86% | 4.2% | 3.7% |
| 36 h | 120 | 0.62% | 0.61% | 48% | 82% | 5.8% | 3.6% |
| 24 h | 120 | 0.56% | 0.61% | 51% | 78% | 5.8% | 3.7% |
| 12 h | 130 | 0.48% | 0.57% | 57% | 83% | 2.3% | 3.2% |
| 6 h | 130 | 0.38% | 0.57% | 61% | 86% | 1.5% | 3.4% |
| 1 h | 130 | 0.25% | 0.57% | 74% | 92% | 0.0% | 2.4% |
| 3 min | 130 | 0.21% | 0.57% | 76% | 95% | 2.3% | 2.1% |

**For a lender:** how often each policy valued collateral above where the stock reopened. The fixed discounts cut
Friday's close by how far it sat above the reopen on earlier closures (95th percentile, or the stricter 99th). The
strict discount gives about as much credit as Prevu, so it is the fair comparison. Discounts and Prevu's band are all
set from earlier closures only; the first 20 cases are skipped for all four. Credit given is the average collateral
value as a share of the reopen value.

| Before reopen | Cases | Over-valued: frozen | Discount (95th) | Strict discount (99th) | Prevu safe value | Credit: strict / Prevu |
|---|---|---|---|---|---|---|
| 47 h | 150 | 30.0% | 12.7% | 4.0% | 4.7% | 96.9% / 97.4% |
| 24 h | 150 | 30.0% | 12.7% | 4.0% | 4.7% | 96.9% / 97.2% |
| 12 h | 160 | 30.6% | 11.9% | 3.8% | 1.9% | 96.9% / 97.7% |
| 6 h | 160 | 30.6% | 11.9% | 3.8% | 1.2% | 96.9% / 97.6% |
| 1 h | 160 | 30.6% | 11.9% | 3.8% | 0.0% | 96.9% / 97.8% |

A day or more out, Prevu over-values about as often as a strict fixed discount and gives slightly more credit; at 47
hours its worst miss is larger (3.95% against 2.83%). Its edge is the
run-up to the reopen, when it over-values less often and still gives more credit, and the moment it has no fresh
estimate, when the feed reverts instead of guessing.

**Live on Base Sepolia.** The estimating code didn't change during any closure: the changes made mid-closure (Nov 28,
Nov 29 and Dec 5) only changed how the publisher caches trade data and the trained model, and retried a dropped post,
none of which changes an estimate (a test checks that the saved model state estimates identically). The rule that keeps the safe value at
or below the lowest live price was added on Nov 30, after the first two and before the third. Every estimate was posted
on-chain soon after it was made (within about 20 minutes, except on the slow Saturday of Dec 4, when posts lagged
by about 80), then scored after the reopen.

| Closure | Estimates | Reopen inside band | Closer than frozen | Typical error, Prevu vs frozen |
|---|---|---|---|---|
| Thanksgiving 2026 (Nov 25 – 26) | 338 | 100% | 81% | 0.15% vs 0.42% |
| Weekend of Nov 27 – 29 | 924 | 100% | 47% | 1.01% vs 1.04% |
| Weekend of Dec 4 – 6 | 760 | 99.7% | 70% | 0.56% vs 0.99% |

The Nov 27 weekend was a mixed result: more than a day before the reopen the estimate was closer than the frozen price
only 25% of the time, and in the last 12 hours 88% of the time. The Dec 4 weekend was better: closer 56% of the time more
than a day out and 98% in the last 12 hours. Its two misses were both Strategy (MSTR) on the Saturday, with the reopen
above the band. MSTR and MSFT were the two stocks where the frozen price did better: MSTR clearly (a 1.3% typical
error against Prevu's 2.8%), MSFT narrowly (0.40% against 0.48%). The safe value stayed below every reopen in all three closures. Only estimates on-chain before the reopen are
scored (10 estimates posted after the reopen are left out in each weekend). The Dec 4 weekend has fewer estimates
because the publisher ran every 80–90 minutes instead of every 30 for about 12 hours on the Saturday (with one gap of
2.5 hours), until a memory fix went in, and three
runs on the Sunday refused to publish because a data capture had failed and the data was stale. Over
Thanksgiving the publisher's first estimate came 6 h 50 min after the close, so that closure has no estimates for its
first hours.

## What isn't proven yet

- **Small samples.** 18 backtest closures and 3 live ones. A band that held over three closures says it held, not
  that it is right-sized.
- **No market-wide shock yet.** The largest move in the backtest was Strategy (MSTR) falling 5.4% over the weekend of
  Nov 13. For the first day, before the weekend markets moved, Prevu's safe value sat up to 4% above the reopen; from a
  day out it was below.
- **Early in a weekend the estimate adds little.** Far from the reopen (36 to 47 hours) it is closer than
  the frozen price in only 48–61% of cases; the safe value is what protects the lender.
- **Calibration far from the reopen.** Once fitted, the band held 78–86% of reopens a day or more out, short of its 90%
  target, and up to 5.8% fell below the safe value against about 5% intended.
- **Thin weekend pools.** A trader could push a small Base pool's price around on a weekend. Pools are vetted against
  the official price while the market is open, and the perpetual market counts alongside them, but a pushed-up price
  would raise the estimate and the safe value, the direction that hurts a lender. Pushing down works too: so a real
  one-source crash isn't missed, the safe value never sits above the lowest weekend market, and on a quiet weekend one
  pool often carries most of the volume, so selling into it pulls the safe value down and can trigger liquidations.
  Liquidate on a low safe value only once two estimates in a row agree (see the Developers page). Nothing on-chain checks for either beyond the
  band's width limit.
- **Crashes.** The oracle takes bands up to 50% wide. In a simulated 40% fall seen by both the Base pools and the
  perpetual market, the model's band came out 89% wide. Since Dec 8 the publisher trims the top of such a band to fit
  and posts the safe value unchanged, rather than refusing and leaving the pre-crash estimate readable for up to 3
  hours; only a safe value more than 50% under the estimate is refused, and then the last estimate stays readable for
  up to 3 hours. No live estimate has come near the limit (the widest was 18%). The fair value lags in a crash: it
  still leans on Friday's close ($71–77 with the market at $60, $45–55 at $30), so don't value collateral on it when
  the safe value is more than 10% under it (live, the gap has never passed 7.3%).
- **Long closures.** Prevu estimates only within 48 hours of the reopen, so over Christmas (closed Dec 24 to Dec 27,
  8 pm New York time) the feed halts until 8 pm on Christmas Day.
- **One key.** A testnet key posts every estimate and also owns the oracle (it sets the calendar and the publisher).
  Production needs separate owner and publisher keys, several independent publishers and a signed data trail.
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

To rerun the backtest, download the raw data snapshot (about 350 MB) from the
[data release](https://github.com/Abdul-Jimoh/prevu/releases/tag/data-2026-11-30): the official Chainlink rounds, the
Base DEX swaps and the vetted pool lists, all read from Base mainnet. It doesn't include the Hyperliquid candles the
perp signal uses: that is Hyperliquid's data, not ours to redistribute. `node scripts/capture-hl-candles.mjs` fetches
them, but Hyperliquid's API only keeps about the last 5,000 candles per interval, so the earliest closures' perp
history can't be fetched again. `data/MANIFEST.sha256` still pins every candle file the published results used.

```sh
tar -xJf prevu-data-raw-2026-11-30.tar.xz -C data   # creates data/raw/
node scripts/data-manifest.mjs --check              # every file must match data/MANIFEST.sha256
pnpm backtest                                       # several minutes
pnpm --filter @prevu/estimator exec tsx src/analysis/lender.ts
```

The live scores need official rounds from after the snapshot (each closure is scored against the first round after
its reopen). Those are public on Base mainnet, so fetch them, then score; run the backtest first, because with the
newer rounds it would also pick up the closures after Nov 29:

```sh
node scripts/capture-feed-rounds.mjs                # adds the rounds after Nov 30 (Base mainnet RPC, no key)
pnpm --filter @prevu/estimator exec tsx src/analysis/live-closure.ts 2026-11-26T12:00Z thanksgiving-2026
pnpm --filter @prevu/estimator exec tsx src/analysis/live-closure.ts 2026-11-29T12:00Z weekend-2026-11-28
pnpm --filter @prevu/estimator exec tsx src/analysis/live-closure.ts 2026-12-06T12:00Z weekend-2026-12-05
```

The repository map is in [AGENTS.md](AGENTS.md).

## Scope

Prevu publishes estimates. It does not offer trading or lending. Base's tokenized stocks are offered only to people
outside the United States. Prevu is independent and not affiliated with or endorsed by Base, Coinbase, Chainlink,
Hyperliquid or the companies whose stocks are mentioned; company logos on the site identify the stocks only. Estimates
are not investment advice.

## Licence

MIT
