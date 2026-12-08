import type { Metadata } from "next";
import { LiveBoard } from "@/components/LiveBoard";
import { MarketReadout } from "@/components/MarketReadout";
import { closureName, LIVE, unix } from "@/lib/data";
import { nyTime } from "@/lib/market";

export const metadata: Metadata = { title: "Live estimates" };

export default function Live() {
  return (
    <>
      <section className="pad">
        <div className="wrap hero-head" style={{ borderTop: 0, paddingTop: 40 }}>
          <div>
            <span className="tag live">Live on Base Sepolia</span>
            <h1 style={{ marginTop: 14 }}>Ten stocks, priced through the weekend</h1>
            <p className="lede">
              While the US market is closed, Prevu publishes an estimate, a safe range and the safe value lenders use for each
              stock every 30 minutes. This page reads them straight from the chain.
            </p>
          </div>
          <MarketReadout />
        </div>
      </section>

      <section className="pad">
        <div className="wrap">
          <LiveBoard />
        </div>
      </section>

      <section className="section pad" style={{ marginTop: 40 }}>
        <div className="wrap">
          <span className="tag">Scoreboard</span>
          <h2>Every closure run live, scored after the reopen</h2>
          <p className="lede">Each estimate published during the closure, compared with the first official price after the market reopened. Misses stay in.</p>
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  <th>Closure</th><th>Reopened</th>
                  <th className="n">Estimates</th><th className="n">Reopen inside band</th><th className="n">Closer than frozen</th>
                  <th className="n">Typical error, Prevu</th><th className="n">Typical error, frozen</th><th className="n">Band width</th>
                </tr>
              </thead>
              <tbody>
                {[...LIVE].reverse().map((c) => (
                  <tr key={c.label}>
                    <td>{closureName(c)}</td>
                    <td className="mute small">{nyTime(unix(c.closure.reopen), true)} ET</td>
                    <td className="n">{c.overall.estimates}</td>
                    <td className="n">{c.overall.inBandPct}%</td>
                    <td className="n">{c.overall.beatFrozenPct}%</td>
                    <td className="n">{(c.overall.medianAbsErrBps / 100).toFixed(2)}%</td>
                    <td className="n">{(c.overall.medianAbsFrozenErrBps / 100).toFixed(2)}%</td>
                    <td className="n">{c.overall.medianBandWidthPct.toFixed(1)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="note">Typical error is the median distance from the reopen price; band width is the median of upper minus lower, as a share of the fair value.</p>
        </div>
      </section>

      <section className="section pad">
        <div className="wrap">
          <span className="tag">Testnet setup</span>
          <h2>What&apos;s real here, and what stands in</h2>
          <div className="rows" style={{ marginTop: 18 }}>
            <div><span>Prices</span><span>Real. Estimates come from live Base mainnet DEX swaps, Hyperliquid perpetuals and the official Chainlink feeds.</span></div>
            <div><span>Official feed</span><span>Base mainnet&apos;s Chainlink rounds, copied onto Base Sepolia with their original values and times. Base Sepolia has no stock feeds of its own.</span></div>
            <div><span>Tokens and vaults</span><span>Test stand-ins on Base Sepolia, labelled as such. Nothing here holds value.</span></div>
            <div><span>Publisher</span><span>One server that estimates and posts every 30 minutes. If it stops, the feed halts rather than serving a stale price.</span></div>
            <div><span>Long closures</span><span>Prevu only estimates within 48 hours of the reopen, the furthest out it was trained. Christmas closes the market from Thursday Dec 24 to Sunday Dec 27 (8 pm New York time), so the feed halts until 8 pm on Christmas Day, then runs as usual.</span></div>
          </div>
        </div>
      </section>
    </>
  );
}
