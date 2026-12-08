import type { Metadata } from "next";
import { ClosurePicker } from "@/components/ClosurePicker";
import { HorizonChart } from "@/components/HorizonChart";
import { BACKTEST, closureName, LENDER, LIVE, unix } from "@/lib/data";
import { hLabel, REPO } from "@/lib/site";

export const metadata: Metadata = { title: "Proof" };

const day = (t: number) => new Date(t * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" });
const B = BACKTEST.byHoursBeforeReopen;
const T = BACKTEST.trained.byHoursBeforeReopen;
type Row = (typeof B)[number];

function BacktestTable({ rows }: { rows: Row[] }) {
  return (
    <div className="tablewrap">
      <table>
        <thead>
          <tr>
            <th>Before the reopen</th><th className="n">Typical error, Prevu</th><th className="n">Typical error, frozen</th>
            <th className="n">Prevu closer</th><th className="n">Reopen inside band</th><th className="n">Reopen below safe value</th><th className="n">Band width</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.h}>
              <td>{hLabel(r.h)}</td>
              <td className="n">{f2(r.prevuMedianBps)}%</td><td className="n">{f2(r.frozenMedianBps)}%</td>
              <td className="n">{Math.round(r.closerPct)}%</td><td className="n">{r.coveragePct.toFixed(1)}%</td>
              <td className="n">{r.belowLowerPct.toFixed(1)}%</td><td className="n">{r.bandWidthPct.toFixed(1)}%</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
const f2 = (bps: number) => (bps / 100).toFixed(2);
const lenderRows = LENDER.byHoursBeforeReopen.filter((r) => [47, 24, 12, 6, 1].includes(r.hoursBeforeReopen));

function Bar({ v, max }: { v: number; max: number }) {
  return <span aria-hidden="true" style={{ display: "inline-block", width: 56, height: 8, marginLeft: 10, background: "var(--rule)", borderRadius: 4, verticalAlign: 1, overflow: "hidden" }}>
    <span style={{ display: "block", height: "100%", width: `${(100 * v) / max}%`, background: "var(--frozen)", borderRadius: 4 }} />
  </span>;
}

export default function Proof() {
  const maxOver = Math.max(...lenderRows.map((r) => r.frozen.overValuedPct));
  return (
    <>
      <section className="pad">
        <div className="wrap" style={{ paddingBlock: "40px 10px" }}>
          <span className="tag">Proof</span>
          <h1 style={{ marginTop: 14 }}>Does it work? The numbers, misses included</h1>
          <p className="lede">
            Two questions matter to a lender, and the first matters most. Does Prevu&apos;s safe value (the lower band) stay below
            where the stock reopens, so collateral isn&apos;t over-valued? And is its estimate closer to the reopen than the frozen
            price? Every number on this page is
            produced by the code in the repository from recorded on-chain and exchange data.
          </p>
        </div>
      </section>

      <section className="section pad">
        <div className="wrap">
          <span className="tag">P.01 Backtest</span>
          <h2>{BACKTEST.closures} closures, {B[0]!.cases} stock-closures at each point in time</h2>
          <p className="lede">
            Every weekend and holiday from {day(BACKTEST.first.close)} to {day(BACKTEST.last.reopen)}, for all {BACKTEST.stocks} stocks. At each
            point before the reopen, Prevu used only data that existed at that moment, and its weights and band were fitted
            only on earlier closures.
          </p>
          <HorizonChart rows={B.map((r) => ({ h: r.h, prevu: r.prevuMedianBps / 100, frozen: r.frozenMedianBps / 100, note: `closer in ${Math.round(r.closerPct)}% of cases` }))} />
          <BacktestTable rows={B} />
          <p className="note">
            Typical error is the median distance from the first official price after the reopen. The band targets 90% of reopens inside it, so
            about 5% may fall below the safe value. Far from the reopen, Prevu&apos;s estimate is closer than the frozen price in only 48–61% of cases: weekend
            markets are thin, and most weekends barely move. It gets clearly better as the reopen nears and the perpetual markets fill in.
          </p>
          <h3 style={{ marginTop: 34 }}>Once the band is fitted: the {BACKTEST.trained.closures} closures from {day(BACKTEST.trained.first!.close)}</h3>
          <p className="lede">
            The first closures had no Base exchange data and little history, so their bands started wide and caught nearly everything.
            From {day(BACKTEST.trained.first!.close)} on, the band is fitted on past closures. This is the fairer test, and it falls short of the
            target far from the reopen: {Math.round(Math.min(...T.slice(0, 4).map((r) => r.coveragePct)))}–{Math.round(Math.max(...T.slice(0, 4).map((r) => r.coveragePct)))}% inside the band a day or more out, and{" "}
            {Math.max(...T.map((r) => r.belowLowerPct)).toFixed(1)}% below the safe value at worst, against about 5% intended.
          </p>
          <BacktestTable rows={T} />
        </div>
      </section>

      <section className="section pad">
        <div className="wrap">
          <span className="tag">P.02 For lenders</span>
          <h2>How often would a lender have over-valued the collateral?</h2>
          <p className="lede">
            Four ways to price a stock on a weekend, over the same backtest. The fixed discounts are what a lender could use today: cut
            Friday&apos;s close by how far it sat above the reopen on earlier closures, at the 95th percentile or the stricter 99th. The strict
            discount lends about as much as Prevu, so it is the fair comparison.
          </p>
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  <th>Before the reopen</th>
                  <th className="n">Frozen price</th><th className="n">Discount (95th)</th><th className="n">Strict discount (99th)</th><th className="n">Prevu safe value</th>
                  <th className="n">Worst miss, strict</th><th className="n">Worst miss, Prevu</th>
                  <th className="n">Credit, strict</th><th className="n">Credit, Prevu</th>
                </tr>
              </thead>
              <tbody>
                {lenderRows.map((r) => (
                  <tr key={r.hoursBeforeReopen}>
                    <td>{hLabel(r.hoursBeforeReopen)}</td>
                    <td className="n">{r.frozen.overValuedPct.toFixed(1)}%<Bar v={r.frozen.overValuedPct} max={maxOver} /></td>
                    <td className="n">{r.haircut.overValuedPct.toFixed(1)}%<Bar v={r.haircut.overValuedPct} max={maxOver} /></td>
                    <td className="n">{r.strict.overValuedPct.toFixed(1)}%<Bar v={r.strict.overValuedPct} max={maxOver} /></td>
                    <td className="n">{r.prevu.overValuedPct.toFixed(1)}%<Bar v={r.prevu.overValuedPct} max={maxOver} /></td>
                    <td className="n">+{r.strict.worstOverPct.toFixed(2)}%</td><td className="n">+{r.prevu.worstOverPct.toFixed(2)}%</td>
                    <td className="n">{r.strict.meanCreditPct.toFixed(1)}%</td><td className="n">{r.prevu.meanCreditPct.toFixed(1)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="note">
            The first four columns show how often each price sat above the reopen. Worst miss is the largest amount by which it did. Credit
            is the average collateral value as a share of the reopen value. {lenderRows[0]!.cases}–{lenderRows.at(-1)!.cases} cases per row: the
            first closures are left out for all four, because the discounts need history. The strict discount was suggested by an outside
            review of this build.
          </p>
          <div className="callout">
            <p style={{ margin: 0 }}>
              Stated plainly: a day or more before the reopen, Prevu over-values about as often as a strict fixed discount and lends slightly
              more; two days out its worst miss is larger. Its
              edge is the run-up to the reopen, when it over-values less often and still lends more, and the moment it has no fresh estimate,
              when its feed stops instead of guessing.
            </p>
          </div>
        </div>
      </section>

      <section className="section pad">
        <div className="wrap">
          <span className="tag live">P.03 Live</span>
          <h2>Run live on Base Sepolia</h2>
          <p className="lede">
            Out of sample: the estimating code didn&apos;t change during any closure. The changes made mid-closure (Nov 28, Nov 29 and Dec 5) only changed how the publisher caches trade data and the trained model, and retried a dropped post, none of which changes an estimate (a test checks that the saved model state estimates identically). Every estimate was posted on-chain soon after it was made (within about 20 minutes, except on the slow Saturday of Dec 4, when posts lagged by about 80), then scored after
            the reopen. The rule that keeps the safe value at or below the lowest live price (see the method below) was added on Nov 30, after the first two
            closures and before the third. Only estimates on-chain before the reopen are scored. Over Thanksgiving the first estimate came 6 h 50 min after
            the close, so that closure has none for its first hours. Over the weekend of Dec 4 the publisher ran every 80–90 minutes instead of every 30 for about 12
            hours on the Saturday (with one gap of 2.5 hours), until a memory fix went in, and skipped three runs on the Sunday because a data capture had failed and the data was stale.
          </p>
          {LIVE.map((c) => (
            <div key={c.label} style={{ marginTop: 26 }}>
              <h3>{closureName(c)}</h3>
              <div className="stats" style={{ marginTop: 12 }}>
                <div><b className="num">{c.overall.estimates}</b><span>estimates published</span></div>
                <div><b className="num">{c.overall.inBandPct}%</b><span>held the reopen inside the band</span></div>
                <div><b className="num">{c.overall.beatFrozenPct}%</b><span>were closer than the frozen price</span></div>
                <div><b className="num">{f2(c.overall.medianAbsErrBps)}%</b><span>typical error, against {f2(c.overall.medianAbsFrozenErrBps)}% frozen</span></div>
              </div>
              <ClosurePicker c={c} />
            </div>
          ))}
        </div>
      </section>

      <section className="section pad">
        <div className="wrap">
          <span className="tag">P.04 Method</span>
          <h2>How an estimate is made</h2>
          <div className="rows" style={{ marginTop: 18 }}>
            <div><span>Sources</span><span>The token&apos;s swaps against USDC on vetted Base DEX pools; the same stock&apos;s perpetual future on trade.xyz (Hyperliquid); the last official round before the close.</span></div>
            <div><span>Fair value</span><span>A weighted blend of the sources that are fresh, each weighted by its past accuracy on earlier closures at the same distance from the reopen.</span></div>
            <div><span>Band</span><span>Built from the errors the blend made on earlier closures at that distance from the reopen, scaled up when sources disagree, and fitted to hold 90% of reopens. The safe value never sits above the lowest live price: if one source shows a crash the others haven&apos;t, the safe value follows it down.</span></div>
            <div><span>On-chain</span><span>The oracle holds the NYSE calendar of closures, so the chain itself decides whether the market is open. The feed returns Prevu&apos;s lower band only for a fresh estimate (at most 3 hours old) from the current closure, and halts otherwise.</span></div>
          </div>
        </div>
      </section>

      <section className="section pad">
        <div className="wrap">
          <span className="tag">P.05 Limits</span>
          <h2>What this doesn&apos;t prove yet</h2>
          <div className="rows" style={{ marginTop: 18 }}>
            <div><span>Small samples</span><span>The tokens launched in August 2026, so the backtest has {BACKTEST.closures} closures. The live record so far is {LIVE.length === 1 ? "one quiet holiday" : `${LIVE.length} closures`}. A band that held through a few calm closures shows it held, not that it is right-sized.</span></div>
            <div><span>Wide bands</span><span>Bands run around 5–6% wide over the whole backtest (2–4% once fitted on past closures, from Sep 11), and wider for some stocks. NVDA&apos;s live band was 14% wide, and its estimate was closer than the frozen price only a fifth of the time over Thanksgiving.</span></div>
            <div><span>Early in a weekend</span><span>Over the weekend of Nov 27, more than a day before the reopen, the estimate was closer than the frozen price only a quarter of the time; over the weekend of Dec 4, a little over half the time. Its safe value still stayed below every reopen, so lenders were covered, but that far out the estimate itself adds little. Over the weekend of Dec 4, the frozen price did better on two stocks: Strategy (MSTR) clearly, a 1.3% typical error against Prevu&apos;s 2.8%, and Microsoft (MSFT) narrowly, 0.40% against 0.48%.</span></div>
            <div><span>Big weekends</span><span>The largest move in the backtest was Strategy (MSTR) falling 5.4% over the weekend of Nov 13. For the first day, before the weekend markets moved, Prevu&apos;s safe value sat up to 4% above where it reopened; from a day out it was below. No closure has had a market-wide shock yet. The design targets that case; the record doesn&apos;t show it.</span></div>
            <div><span>Thin weekend pools</span><span>A trader could push a small Base pool&apos;s price around on a weekend. Pools are vetted against the official price while the market is open, and the perpetual market counts alongside them, but a pushed-up price would raise the estimate and the safe value, which is the direction that hurts a lender. Pushing down works too: so a real one-source crash isn&apos;t missed, the safe value never sits above the lowest weekend market, and on a quiet weekend one pool often carries most of the volume, so selling into it pulls the safe value down with it. That can trigger liquidations (the Developers page says how to guard against it). Nothing on-chain checks for either beyond the band&apos;s width limit.</span></div>
            <div><span>Crashes</span><span>The oracle takes bands up to 50% wide. In a simulated 40% fall seen by both the Base pools and the perpetual market, the model&apos;s band came out 89% wide. Rather than refuse it and leave the pre-crash estimate readable for up to 3 hours, the publisher trims the top of the band to fit and posts the safe value unchanged; the trimmed top is logged. Only a safe value more than 50% under the estimate is refused, and then the last estimate stays readable for up to 3 hours. The fair value lags in a crash: it still leans on Friday&apos;s close, so with the market down to $60 from $100 it sat at $71–77, and at $30 it sat at $45–55. Lenders should value collateral on the safe value, never the fair value, when the two are far apart (the Developers page gives a rule). This was added on Dec 8, after the three scored closures; none of their estimates came near the limit (the widest live band was 18%).</span></div>
            <div><span>Publisher</span><span>One testnet key publishes, and the same key owns the oracle (it sets the calendar and the publisher). A production version needs separate owner and publisher keys, several independent publishers and a signed data trail.</span></div>
            <div><span>Data</span><span>Hyperliquid doesn&apos;t serve old trade history, so the backtest relies on copies captured during the build. A SHA-256 manifest of every file is in the repository (data/MANIFEST.sha256). The on-chain feed and Base exchange data are in the repository&apos;s data release; the Hyperliquid candles are Hyperliquid&apos;s data and are not redistributed.</span></div>
          </div>
        </div>
      </section>

      <section className="section pad">
        <div className="wrap">
          <span className="tag">P.06 Reproduce</span>
          <h2>Run every number yourself</h2>
          <pre><code>{`git clone ${REPO} && cd prevu && pnpm install
# download the data release (see the README), then:
tar -xJf prevu-data-raw-2026-11-30.tar.xz -C data
node scripts/data-manifest.mjs --check
pnpm backtest                                   # P.01, writes estimator/results/backtest.json
pnpm --filter @prevu/estimator exec tsx src/analysis/lender.ts          # P.02
node scripts/capture-feed-rounds.mjs            # P.03 needs the official rounds after each reopen
pnpm --filter @prevu/estimator exec tsx src/analysis/live-closure.ts \\
  2026-12-06T12:00Z weekend-2026-12-05         # P.03, estimates read from Base Sepolia`}</code></pre>
          <p className="note">Run the backtest before fetching newer rounds: with them it also picks up the closures after its data cut-off. The README lists every command.</p>
          <p className="note">Generated {day(unix(BACKTEST.generatedAt))}; data through {day(unix(BACKTEST.dataThrough))}.</p>
        </div>
      </section>
    </>
  );
}
