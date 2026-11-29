import Link from "next/link";
import { ClosureChart } from "@/components/ClosureChart";
import { MarketReadout } from "@/components/MarketReadout";
import { Reveal } from "@/components/Reveal";
import { VaultLive } from "@/components/VaultLive";
import { Weekend } from "@/components/Weekend";
import { BACKTEST, lenderAt, THANKSGIVING as T, unix } from "@/lib/data";
import { pct } from "@/lib/site";

const l24 = lenderAt(24);
const cov = BACKTEST.byHoursBeforeReopen.map((r) => r.coveragePct);

function Chapter({ no, title, intro, children }: { no: string; title: string; intro: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="section pad">
      <Reveal className="wrap chapter">
        <div className="rail">
          <span className="no">{no}</span>
          <h2>{title}</h2>
          <p>{intro}</p>
        </div>
        <div>{children}</div>
      </Reveal>
    </section>
  );
}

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
                Stock tokens on Base trade all weekend, but their official prices stop on Friday night. Prevu estimates the real
                value until Monday, with a safe range lenders can rely on.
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

      <Chapter no="01" title="The problem" intro="A frozen price looks safe. Over a bad weekend it costs a lender real money. Switch between the two apps to see why.">
        <Weekend />
      </Chapter>

      <Chapter no="02" title="How Prevu fixes it" intro="While the US market is shut, Prevu watches the markets that keep trading and publishes its estimate on Base every 30 minutes.">
        <div className="pipe">
          <div className="node">
            <span className="k">Still trading</span>
            <ul>
              <li>The token on Base exchanges</li>
              <li>24/7 futures on the same stock</li>
              <li>Friday&apos;s official close</li>
            </ul>
          </div>
          <span className="arrow" aria-hidden="true" />
          <div className="node core">
            <span className="k">Prevu</span>
            <h3>An estimate and a safe range</h3>
            <p>Each source counts by how accurate it has been. The range widens the longer the market is shut.</p>
          </div>
          <span className="arrow" aria-hidden="true" />
          <div className="node">
            <span className="k">On Base</span>
            <h3>A price feed</h3>
            <p>Official price while the market is open; the bottom of the safe range while it is closed.</p>
          </div>
          <span className="arrow" aria-hidden="true" />
          <div className="node">
            <span className="k">Lending apps</span>
            <h3>Keep lending, safely</h3>
            <p>No stale price to exploit. With no fresh estimate the feed stops instead of guessing.</p>
          </div>
        </div>
      </Chapter>

      <section className="section pad">
        <Reveal className="wrap">
          <div className="chapter" style={{ marginBottom: 28 }}>
            <div className="rail">
              <span className="no">03</span>
              <h2>One real weekend, replayed</h2>
            </div>
            <p className="lede" style={{ alignSelf: "end" }}>
              Sandisk (SNDK) over Thanksgiving 2026: every estimate Prevu published live, against the price lenders were reading. Drag
              across the chart to move through the closure.
            </p>
          </div>
          <ClosureChart
            symbol="SNDK" points={T.series.SNDK!} frozen={T.frozen.SNDK!} reopen={T.reopen.SNDK} explain
            close={unix(T.closure.close)} reopenAt={unix(T.closure.reopen)}
            caption="The hatched stretch is a publisher outage: the computer running it slept. It now runs on a server. All ten stocks are on the Proof page."
          />
          <div className="stats" style={{ marginTop: 30 }}>
            <div><b className="num">{T.overall.estimates}</b><span>estimates published live over the holiday, across 10 stocks</span></div>
            <div><b className="num">{T.overall.inBandPct}%</b><span>had the reopen price inside their safe range</span></div>
            <div><b className="num">{(T.overall.medianAbsErrBps / 100).toFixed(2)}%</b><span>typical distance from the reopen, Prevu</span></div>
            <div><b className="num">{(T.overall.medianAbsFrozenErrBps / 100).toFixed(2)}%</b><span>typical distance from the reopen, official price</span></div>
          </div>
        </Reveal>
      </section>

      <Chapter no="04" title="Live right now" intro="Two demo lending vaults on Base Sepolia accept a test Strategy (MSTR) token. Same code, same 70% limit. One reads the official price, the other reads Prevu.">
        <VaultLive />
        <p className="bridge"><Link href="/live/">See all ten stocks live →</Link></p>
      </Chapter>

      <Chapter no="05" title="Tested on every weekend so far" intro={`${BACKTEST.closures} weekends and holidays since the tokens launched, 10 stocks. Each estimate used only data available at the time.`}>
        <h3 style={{ marginBottom: 14 }}>How often a lender would have valued collateral above where the stock reopened</h3>
        <div className="bars">
          <div><span className="lbl">Official price<small>what lenders read today</small></span><span className="track"><span className="fill" style={{ width: `${l24.frozen.overValuedPct}%`, display: "block" }} /></span><span className="v">{pct(l24.frozen.overValuedPct, 0)}</span></div>
          <div><span className="lbl">Fixed weekend discount<small>learned from past weekends</small></span><span className="track"><span className="fill" style={{ width: `${l24.haircut.overValuedPct}%`, display: "block" }} /></span><span className="v">{pct(l24.haircut.overValuedPct, 0)}</span></div>
          <div><span className="lbl">Prevu&apos;s safe range<small>its bottom edge</small></span><span className="track"><span className="fill us" style={{ width: `${l24.prevu.overValuedPct}%`, display: "block" }} /></span><span className="v">{pct(l24.prevu.overValuedPct, 0)}</span></div>
        </div>
        <p className="note">Measured 24 hours before each reopen. The reopen landed inside Prevu&apos;s range {Math.round(Math.min(...cov))}–{Math.round(Math.max(...cov))}% of the time, depending on how far out. The cost: Prevu lends about one percentage point less than the fixed discount.</p>
        <p className="bridge"><Link href="/proof/">All the results, misses included →</Link></p>
      </Chapter>

      <Chapter no="06" title="Change one address" intro="Prevu's feed speaks the Chainlink interface lending apps already use. Swap the address; nothing else changes.">
        <div className="diff" aria-label="Code change: replace the official feed address with Prevu's">
          <div className="c pad1">{"// your lending contract"}</div>
          <div className="del">{"- AggregatorV3Interface feed = AggregatorV3Interface(OFFICIAL_MSTR_FEED);"}</div>
          <div className="add">{"+ AggregatorV3Interface feed = AggregatorV3Interface(PREVU_MSTR_FEED);"}</div>
          <div className="pad2">{"  (, int256 price,, uint256 updatedAt,) = feed.latestRoundData();"}</div>
        </div>
        <div className="row-btns"><Link className="btn" href="/developers/">Developer guide and addresses</Link></div>
      </Chapter>
    </>
  );
}
