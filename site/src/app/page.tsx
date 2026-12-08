import Link from "next/link";
import { MarketReadout } from "@/components/MarketReadout";
import { Reveal } from "@/components/Reveal";
import { Replay } from "@/components/Replay";
import { VaultLive } from "@/components/VaultLive";
import { Weekend } from "@/components/Weekend";
import { BACKTEST, lenderAt, LIVE } from "@/lib/data";
import { pct } from "@/lib/site";

const l24 = lenderAt(24);
const l12 = lenderAt(12);
const l1 = lenderAt(1);
const cov = BACKTEST.trained.byHoursBeforeReopen.map((r) => r.coveragePct);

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
              <h1>A safe price for tokenized stocks while Wall Street is closed.</h1>
              <p className="lede">
                Stock tokens on Base trade all weekend, but their official prices stop on Friday night. Every 30 minutes until the
                reopen, Prevu publishes a safe value lenders can count each token at, and stops rather than guess.
              </p>
              <div className="row-btns">
                <Link className="btn" href="/live/">See today&apos;s estimates</Link>
                <Link className="btn ghost" href="/developers/">Integrate the feed</Link>
                <a className="btn ghost" href="https://youtu.be/AQg54P3sXTk" target="_blank" rel="noopener noreferrer">Watch the demo (2:30)</a>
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
            <h3>A safe value, every 30 minutes</h3>
            <p>An estimate, plus a range for where the stock will reopen. The bottom of the range is the safe value. Each source counts by how accurate it has been.</p>
          </div>
          <span className="arrow" aria-hidden="true" />
          <div className="node">
            <span className="k">On Base</span>
            <h3>A price feed</h3>
            <p>Official price while the market is open; Prevu&apos;s safe value while it is closed.</p>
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
              <h2>Tested live, before the answer was known</h2>
            </div>
            <div style={{ alignSelf: "end" }}>
              <p className="lede">
                Since Thanksgiving, Prevu has published its estimates on Base every 30 minutes while the market was closed (Thanksgiving
                itself started late, and one Saturday ran slower: the Proof page lists every gap), then been scored against where each stock reopened. Nothing could be tuned after the fact, so this is the fairest test there is.
              </p>
              <p className="lede">
                Here is Sandisk (SNDK), the memory-chip maker, in each of the {LIVE.length} closures so far. Drag across the chart to move
                through it.
              </p>
            </div>
          </div>
          <Replay />
        </Reveal>
      </section>

      <Chapter no="04" title="Ada's two apps, running for real" intro="The example from the top of the page, as two lending contracts on Base Sepolia, Base's test network. Each takes a test Strategy (MSTR) token and lends up to 70% of its value. The code is identical; one reads the official price, the other reads Prevu.">
        <VaultLive />
        <p className="bridge"><Link href="/live/">See all ten stocks live →</Link></p>
      </Chapter>

      <Chapter no="05" title="Tested on every weekend so far" intro={`${BACKTEST.closures} weekends and holidays since the tokens launched, 10 stocks. Each estimate used only data available at the time.`}>
        <h3 style={{ marginBottom: 14 }}>How often a lender would have valued collateral above where the stock reopened</h3>
        {[{ l: l24, t: "A day before the reopen" }, { l: l12, t: "12 hours before the reopen" }].map(({ l, t }) => (
          <div key={t} style={{ marginBottom: 22 }}>
            <p className="note" style={{ margin: "0 0 8px" }}>{t}</p>
            <div className="bars">
              <div><span className="lbl">Official price<small>what lenders read today</small></span><span className="track"><span className="fill" style={{ width: `${l.frozen.overValuedPct}%`, display: "block" }} /></span><span className="v">{pct(l.frozen.overValuedPct, 1)}</span></div>
              <div><span className="lbl">Strict weekend discount<small>learned from past weekends; lends about as much as Prevu</small></span><span className="track"><span className="fill" style={{ width: `${l.strict.overValuedPct}%`, display: "block" }} /></span><span className="v">{pct(l.strict.overValuedPct, 1)}</span></div>
              <div><span className="lbl">Prevu&apos;s safe value<small>the bottom of its safe range</small></span><span className="track"><span className="fill us" style={{ width: `${l.prevu.overValuedPct}%`, display: "block" }} /></span><span className="v">{pct(l.prevu.overValuedPct, 1)}</span></div>
            </div>
          </div>
        ))}
        <p className="note">
          A day or more out, Prevu over-values about as often as a strict fixed discount and lends slightly more ({pct(l24.prevu.meanCreditPct, 1)} of
          the reopen value against {pct(l24.strict.meanCreditPct, 1)}). Its edge is the run-up to the reopen: from 12 hours out it
          over-values less often and still lends more, and an hour out it didn&apos;t over-value once ({pct(l1.prevu.overValuedPct, 0)} against{" "}
          {pct(l1.strict.overValuedPct, 1)}). Once its band was fitted, the reopen landed inside Prevu&apos;s range {Math.round(Math.min(...cov))}–{Math.round(Math.max(...cov))}% of
          the time, against a 90% target.
        </p>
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
