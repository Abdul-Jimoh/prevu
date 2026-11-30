import type { Metadata } from "next";
import { ClosurePicker } from "@/components/ClosurePicker";
import { HorizonChart } from "@/components/HorizonChart";
import { BACKTEST, closureName, LENDER, LIVE, unix } from "@/lib/data";
import { hLabel, REPO } from "@/lib/site";

export const metadata: Metadata = { title: "Proof" };

const day = (t: number) => new Date(t * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" });
const B = BACKTEST.byHoursBeforeReopen;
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
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  <th>Before the reopen</th><th className="n">Typical error, Prevu</th><th className="n">Typical error, frozen</th>
                  <th className="n">Prevu closer</th><th className="n">Reopen inside band</th><th className="n">Reopen below lower band</th><th className="n">Band width</th>
                </tr>
              </thead>
              <tbody>
                {B.map((r) => (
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
          <p className="note">
            Typical error is the median distance from the first official price after the reopen. The band targets 90% of reopens inside it, so
            about 5% may fall below the lower band. Far from the reopen, Prevu is only a little better than the frozen price: weekend
            markets are thin, and most weekends barely move. It gets clearly better as the reopen nears and the perpetual markets fill in.
          </p>
        </div>
      </section>

      <section className="section pad">
        <div className="wrap">
          <span className="tag">P.02 For lenders</span>
          <h2>How often would a lender have over-valued the collateral?</h2>
          <p className="lede">
            Three ways to price a stock on a weekend, over the same backtest. The fixed haircut is the fair alternative a lender could use
            today: cut Friday&apos;s close by the 95th percentile of how far it sat above the reopen on earlier closures.
          </p>
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  <th>Before the reopen</th>
                  <th className="n">Frozen price</th><th className="n">Fixed haircut</th><th className="n">Prevu lower band</th>
                  <th className="n">Worst miss, haircut</th><th className="n">Worst miss, Prevu</th>
                  <th className="n">Credit, haircut</th><th className="n">Credit, Prevu</th>
                </tr>
              </thead>
              <tbody>
                {lenderRows.map((r) => (
                  <tr key={r.hoursBeforeReopen}>
                    <td>{hLabel(r.hoursBeforeReopen)}</td>
                    <td className="n">{r.frozen.overValuedPct.toFixed(1)}%<Bar v={r.frozen.overValuedPct} max={maxOver} /></td>
                    <td className="n">{r.haircut.overValuedPct.toFixed(1)}%<Bar v={r.haircut.overValuedPct} max={maxOver} /></td>
                    <td className="n">{r.prevu.overValuedPct.toFixed(1)}%<Bar v={r.prevu.overValuedPct} max={maxOver} /></td>
                    <td className="n">+{r.haircut.worstOverPct.toFixed(2)}%</td><td className="n">+{r.prevu.worstOverPct.toFixed(2)}%</td>
                    <td className="n">{r.haircut.meanCreditPct.toFixed(1)}%</td><td className="n">{r.prevu.meanCreditPct.toFixed(1)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="note">
            The first three columns show how often each price sat above the reopen. Worst miss is the largest amount by which it did. Credit
            is the average collateral value as a share of the reopen value. {lenderRows[0]!.cases} cases per row: the first closures are left
            out for all three, because the haircut needs history.
          </p>
          <div className="callout">
            <p style={{ margin: 0 }}>
              The trade-off, stated plainly: Prevu over-values collateral far less often than either alternative, and its misses shrink as the
              reopen nears. In return it lends about one percentage point less on average than the haircut, because its bands are wide.
            </p>
          </div>
        </div>
      </section>

      <section className="section pad">
        <div className="wrap">
          <span className="tag live">P.03 Live</span>
          <h2>Run live on Base Sepolia</h2>
          <p className="lede">
            Out of sample: the model's code was fixed before these closures began. Every estimate was posted on-chain as it was made, then scored after
            the reopen.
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
            <div><span>Band</span><span>Built from the errors the blend made on earlier closures at that distance from the reopen, scaled up when sources disagree, and fitted to hold 90% of reopens.</span></div>
            <div><span>On-chain</span><span>The oracle holds the NYSE calendar of closures, so the chain itself decides whether the market is open. The feed returns Prevu&apos;s lower band only for a fresh estimate (at most 3 hours old) from the current closure, and halts otherwise.</span></div>
          </div>
        </div>
      </section>

      <section className="section pad">
        <div className="wrap">
          <span className="tag">P.05 Limits</span>
          <h2>What this doesn&apos;t prove yet</h2>
          <div className="rows" style={{ marginTop: 18 }}>
            <div><span>Small samples</span><span>The tokens launched in August 2026, so the backtest has {BACKTEST.closures} closures. The live record so far is {LIVE.length === 1 ? "one quiet holiday" : `${LIVE.length} closures`}. A 100% hit rate on a calm day says the band held, not that it is right-sized.</span></div>
            <div><span>Wide bands</span><span>Bands run around 5–6% wide in the backtest, and wider for some stocks. NVDA&apos;s live band was 14% wide, and its estimate was closer than the frozen price only a fifth of the time over Thanksgiving.</span></div>
            <div><span>Early in a weekend</span><span>Over the weekend of Nov 27, more than a day before the reopen, the estimate was closer than the frozen price only a quarter of the time. Its safe value still stayed below every reopen, so lenders were covered, but that far out the estimate itself adds little.</span></div>
            <div><span>Big weekends</span><span>The largest move so far was Sandisk&apos;s 4.7% over the weekend of Nov 27, which its band (about 15% wide) held. No closure has had a market-wide shock yet. The design targets that case; the record doesn&apos;t show it.</span></div>
            <div><span>Publisher</span><span>One testnet key publishes. A production version needs several independent publishers and a signed data trail.</span></div>
            <div><span>Data</span><span>Hyperliquid doesn&apos;t serve old trade history, so the backtest relies on copies captured during the build. They are published with the repository.</span></div>
          </div>
        </div>
      </section>

      <section className="section pad">
        <div className="wrap">
          <span className="tag">P.06 Reproduce</span>
          <h2>Run every number yourself</h2>
          <pre><code>{`git clone ${REPO} && cd prevu && pnpm install
pnpm backtest                                   # P.01, writes estimator/results/backtest.json
pnpm --filter @prevu/estimator exec tsx src/analysis/lender.ts          # P.02
pnpm --filter @prevu/estimator exec tsx src/analysis/live-closure.ts \\
  2026-11-26T12:00Z thanksgiving-2026          # P.03, read from Base Sepolia`}</code></pre>
          <p className="note">Generated {day(unix(BACKTEST.generatedAt))}; data through {day(unix(BACKTEST.dataThrough))}.</p>
        </div>
      </section>
    </>
  );
}
