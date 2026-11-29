import Link from "next/link";
import { ClosureChart } from "@/components/ClosureChart";
import { MarketReadout } from "@/components/MarketReadout";
import { VaultLive } from "@/components/VaultLive";
import { BACKTEST, bt, lenderAt, THANKSGIVING as T, unix } from "@/lib/data";
import { pct } from "@/lib/site";

const cov = BACKTEST.byHoursBeforeReopen.map((r) => r.coveragePct);
const l24 = lenderAt(24);

export default function Home() {
  return (
    <>
      <section className="pad">
        <div className="wrap">
          <p className="word" aria-hidden="true">prevu</p>
          <div className="hero-head">
            <div>
              <h1>What a tokenized stock is worth while Wall Street is closed.</h1>
              <p className="lede">
                Base&apos;s tokenized stocks trade around the clock, but their official prices stop every Friday night. Prevu
                publishes a fair value with a safe lower band all weekend and through holidays, so lending apps can keep
                accepting stocks as collateral.
              </p>
              <div className="row-btns">
                <Link className="btn" href="/live/">See today&apos;s estimates</Link>
                <Link className="btn ghost" href="/developers/">Integrate the feed</Link>
              </div>
            </div>
            <MarketReadout />
          </div>
        </div>
      </section>

      <section className="pad">
        <div className="wrap">
          <ClosureChart
            symbol="SNDK" points={T.series.SNDK!} frozen={T.frozen.SNDK!} reopen={T.reopen.SNDK}
            close={unix(T.closure.close)} reopenAt={unix(T.closure.reopen)} lend={{ shares: 10, ltv: 0.7 }}
            caption="SNDK over Thanksgiving 2026: every estimate Prevu published live on Base Sepolia, and the first official price after the reopen. Drag or hover to replay it. The hatched stretch is a publisher outage (the machine running it slept); the publisher now runs on a server."
          />
          <div className="stats" style={{ marginTop: 26 }}>
            <div><b className="num">{T.overall.estimates}</b><span>estimates published live over Thanksgiving</span></div>
            <div><b className="num">{T.overall.inBandPct}%</b><span>of them held the reopen price inside the band</span></div>
            <div><b className="num">{(T.overall.medianAbsErrBps / 100).toFixed(2)}%</b><span>typical error, Prevu</span></div>
            <div><b className="num">{(T.overall.medianAbsFrozenErrBps / 100).toFixed(2)}%</b><span>typical error, frozen official price</span></div>
          </div>
          <p className="note">Ten stocks over one quiet holiday is a small sample. The longer test, {BACKTEST.closures} closures since August, is on <Link href="/proof/">Proof</Link>.</p>
        </div>
      </section>

      <section className="section pad">
        <div className="wrap">
          <span className="tag">S.01 The problem</span>
          <h2>The price stops. The token doesn&apos;t.</h2>
          <p className="lede">
            Each stock token has an official Chainlink price that follows the US market: it updates on weekdays and holds
            Friday&apos;s close all weekend. The token itself keeps trading on Base. A lending app that reads the frozen price
            can be gamed, and it can&apos;t act when the real value falls.
          </p>
          <p>Ada runs a lending app that lends 70% of a stock&apos;s value. Bob is a borrower. Here is one bad weekend.</p>
          <div className="story">
            <div className="beat head"><div /><div>Ada&apos;s app reads the official price</div><div>Ada&apos;s app reads Prevu</div></div>
            <div className="beat">
              <div className="day">Friday</div>
              <div>The stock closes at $100. The official price stops there.</div>
              <div>Same. Prevu starts publishing estimates.</div>
            </div>
            <div className="beat">
              <div className="day">Saturday</div>
              <div className="bad">Bad news. The token trades at $60 on Base, but the app still sees $100. Bob buys 10 tokens for $600, borrows $700 against them, and walks away.</div>
              <div className="good">Prevu reads the markets that are open: fair value about $60, lower band $57. On 10 tokens Bob can borrow at most $399.</div>
            </div>
            <div className="beat">
              <div className="day">Earlier loans</div>
              <div className="bad">Loans made on Friday still look healthy, so nobody can liquidate them until Monday.</div>
              <div className="good">Loans pushed past the limit can be liquidated on Saturday, while there is still collateral to cover them.</div>
            </div>
            <div className="beat">
              <div className="day">Monday</div>
              <div className="bad">The market opens at $60. Ada holds $600 of collateral against Bob&apos;s $700 loan: a $100 loss for every 10 tokens.</div>
              <div className="good">$600 of collateral against a $399 loan. Nothing lost.</div>
            </div>
          </div>
          <p className="note">An illustration with round numbers. Real weekend moves are usually smaller; the measured ones are on Proof.</p>
        </div>
      </section>

      <section className="section pad">
        <div className="wrap">
          <span className="tag">S.02 How it works</span>
          <h2>Watch what&apos;s still trading, estimate, publish</h2>
          <div className="cols">
            <div>
              <span className="step">01</span>
              <h3>Watch the markets that stay open</h3>
              <p className="mute">The token&apos;s own swaps on Base DEXs, the same stock&apos;s 24/7 perpetual future on trade.xyz (Hyperliquid), and Friday&apos;s official close.</p>
            </div>
            <div>
              <span className="step">02</span>
              <h3>Estimate a fair value and a band</h3>
              <p className="mute">Each source counts by how accurate it was on past weekends. The band widens the longer the market is shut and when sources disagree, and is tuned to hold the reopen about 90% of the time.</p>
            </div>
            <div>
              <span className="step">03</span>
              <h3>Publish to Base every 30 minutes</h3>
              <p className="mute">A Chainlink-compatible feed gives lenders the official price while the market is open and Prevu&apos;s lower band while it is closed. With no fresh estimate it refuses to answer instead of serving a stale price.</p>
            </div>
          </div>
        </div>
      </section>

      <section className="section pad">
        <div className="wrap">
          <span className="tag live">S.03 Right now, on Base Sepolia</span>
          <h2>Two vaults, one difference</h2>
          <p className="lede">Two demo lending vaults accept a test MSTR token. One reads the official feed, the other reads Prevu. Pick a deposit size and see what each would lend.</p>
          <VaultLive />
        </div>
      </section>

      <section className="section pad">
        <div className="wrap">
          <span className="tag">S.04 Proof</span>
          <h2>Tested on every closure since the tokens launched</h2>
          <p className="lede">
            {BACKTEST.closures} weekends and holidays, {BACKTEST.stocks} stocks, each estimate made only from data available at the time and scored
            against the first official price after the reopen.
          </p>
          <div className="stats" style={{ marginTop: 22 }}>
            <div><b className="num">{pct(l24.prevu.overValuedPct, 0)}</b><span>of collateral valuations sat above the reopen with Prevu&apos;s lower band, 24 h out. With the frozen price: {pct(l24.frozen.overValuedPct, 0)}.</span></div>
            <div><b className="num">{(bt(1).prevuMedianBps / 100).toFixed(2)}%</b><span>typical error one hour before the reopen. The frozen price: {(bt(1).frozenMedianBps / 100).toFixed(2)}%.</span></div>
            <div><b className="num">{Math.round(Math.min(...cov))}–{Math.round(Math.max(...cov))}%</b><span>of reopens inside the band, by hours before the reopen</span></div>
            <div><b className="num">{pct(bt(24).closerPct, 0)}</b><span>of estimates closer than the frozen price, 24 h out</span></div>
          </div>
          <div className="row-btns"><Link className="btn ghost" href="/proof/">Read the full results, misses included</Link></div>
        </div>
      </section>

      <section className="section pad">
        <div className="wrap">
          <span className="tag">S.05 For lending apps</span>
          <h2>Change one address</h2>
          <p className="lede">Prevu&apos;s feed speaks the same Chainlink interface lenders already read. Point your collateral price at it; nothing else changes.</p>
          <pre><code>{`// before: the official feed, frozen all weekend
AggregatorV3Interface feed = AggregatorV3Interface(OFFICIAL_MSTR_FEED);
// after: official while the market is open, Prevu's lower band while it is closed
AggregatorV3Interface feed = AggregatorV3Interface(PREVU_MSTR_LOWER);

(, int256 price,, uint256 updatedAt,) = feed.latestRoundData();`}</code></pre>
          <div className="row-btns"><Link className="btn" href="/developers/">Developer guide and addresses</Link></div>
        </div>
      </section>
    </>
  );
}
