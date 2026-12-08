import type { Metadata } from "next";
import { D, EXPLORER, SYMBOLS } from "@/lib/chain";
import { REPO } from "@/lib/site";
import { Ticker } from "@/components/Ticker";

export const metadata: Metadata = { title: "Developers" };

const A = ({ a }: { a: string }) => <a className="addr" href={`${EXPLORER}/address/${a}`}>{a}</a>;

export default function Developers() {
  return (
    <>
      <section className="pad">
        <div className="wrap" style={{ paddingBlock: "40px 10px" }}>
          <span className="tag">Developers</span>
          <h1 style={{ marginTop: 14 }}>Integrate Prevu in one address</h1>
          <p className="lede">
            Each stock has a Prevu feed that implements Chainlink&apos;s AggregatorV3Interface. While the market is open it passes the official
            price through. While it is closed it returns Prevu&apos;s safe value, the lower edge of its band. When it can&apos;t give a safe answer it reverts, so your app pauses
            instead of lending against a stale price.
          </p>
        </div>
      </section>

      <section className="section pad">
        <div className="wrap">
          <span className="tag">D.01 Quick start</span>
          <h2>Read it like any Chainlink feed</h2>
          <pre><code>{`import {AggregatorV3Interface} from "chainlink/AggregatorV3Interface.sol";

contract MyLender {
    AggregatorV3Interface public immutable mstrPrice;   // Prevu MSTR lower-band feed

    constructor(AggregatorV3Interface feed) { mstrPrice = feed; }

    function collateralPrice() public view returns (uint256) {
        // Reverts with NoFreshEstimate, ScheduleExpired or OfficialNotResumed when no safe price exists.
        (, int256 answer,, uint256 updatedAt,) = mstrPrice.latestRoundData();
        require(answer > 0 && block.timestamp - updatedAt <= 26 hours, "stale");
        return uint256(answer); // 8 decimals, like the official feed
    }
}`}</code></pre>
          <p>The same read from TypeScript with viem:</p>
          <pre><code>{`import { createPublicClient, http, parseAbi } from "viem";
import { baseSepolia } from "viem/chains";

const client = createPublicClient({ chain: baseSepolia, transport: http() });
const [, answer, , updatedAt] = await client.readContract({
  address: "${D.MSTR.prevuLower}", // MSTR, lower band
  abi: parseAbi(["function latestRoundData() view returns (uint80, int256, uint256, uint256, uint80)"]),
  functionName: "latestRoundData",
});
console.log(Number(answer) / 1e8, new Date(Number(updatedAt) * 1000));`}</code></pre>
        </div>
      </section>

      <section className="section pad">
        <div className="wrap">
          <span className="tag">D.02 Behaviour</span>
          <h2>What the feed returns, and when it refuses</h2>
          <div className="tablewrap">
            <table>
              <thead><tr><th>Situation</th><th>latestRoundData returns</th></tr></thead>
              <tbody>
                <tr><td>Market open, official feed has posted since the last reopen</td><td>The official round, unchanged</td></tr>
                <tr><td>Market closed, Prevu estimate from this closure, at most 3 hours old</td><td>Prevu&apos;s lower band (or fair value, on the fair feed); the round id has the top bit set</td></tr>
                <tr><td>Market closed, no fresh estimate</td><td>Reverts: NoFreshEstimate</td></tr>
                <tr><td>Market open, official feed hasn&apos;t posted since the reopen (5 minute grace)</td><td>Reverts: OfficialNotResumed</td></tr>
                <tr><td>The on-chain calendar reaches less than 7 days ahead</td><td>Reverts: ScheduleExpired</td></tr>
              </tbody>
            </table>
          </div>
          <div className="rows" style={{ marginTop: 26 }}>
            <div><span>Who decides &ldquo;closed&rdquo;</span><span>The oracle holds the NYSE calendar of closures on-chain, so a publisher outage can&apos;t make a closed market look open, or the reverse.</span></div>
            <div><span>Lower or fair</span><span>Use the lower-band feed to value collateral: it is below the reopen about 95% of the time. The fair-value feed suits display and accounting.</span></div>
            <div><span>Liquidations</span><span>The safe value is low on purpose, so a vault that liquidates on it will close some loans the reopen would have left healthy. Use it to cap new borrowing. For liquidations, a wider margin on weekends works, or the fair-value feed with one rule: if the safe value is more than 10% under the fair value (it has never been more than 7.3% live), the weekend markets have moved far from Friday&apos;s close, and the fair value lags such moves. Then stop using the fair value, liquidate on the safe value, and only once two estimates in a row (about 30 minutes apart) agree, since selling hard into a thin weekend pool can pull the safe value down for a while.</span></div>
            <div><span>Decimals</span><span>8, the same as the official stock feeds. Values are total-return, like the official feeds.</span></div>
            <div><span>Full estimate</span><span>For the fair value, both band edges, the regime and the official feed&apos;s staleness in one call, read the oracle&apos;s latest function with the token address.</span></div>
            <div><span>History</span><span>Every Prevu round stays readable through getRoundData and the oracle&apos;s estimate function, so a liquidation can be audited later.</span></div>
          </div>
        </div>
      </section>

      <section className="section pad">
        <div className="wrap">
          <span className="tag">D.03 Addresses</span>
          <h2>Base Sepolia (chain {D.chainId})</h2>
          <p className="lede">Testnet deployment. The tokens are test stand-ins; the official feeds replay Base mainnet&apos;s Chainlink rounds with their original values and times.</p>
          <div className="rows" style={{ marginTop: 12 }}>
            <div><span>Prevu oracle</span><A a={D.oracle} /></div>
            <div><span>Demo vault, official feed</span><A a={D.vaultFrozenFeed} /></div>
            <div><span>Demo vault, Prevu feed</span><A a={D.vaultPrevu} /></div>
            <div><span>Test USDC</span><A a={D.usdc} /></div>
            <div><span>Publisher</span><A a={D.publisher} /></div>
          </div>
          <div className="tablewrap" style={{ marginTop: 26 }}>
            <table>
              <thead><tr><th>Stock</th><th>Prevu lower band</th><th>Prevu fair value</th><th>Official (replay)</th><th>Test token</th></tr></thead>
              <tbody>
                {SYMBOLS.map((s) => (
                  <tr key={s}>
                    <td><Ticker s={s} /></td>
                    <td><A a={D[s].prevuLower} /></td><td><A a={D[s].prevuFair} /></td>
                    <td><A a={D[s].officialReplay} /></td><td><A a={D[s].token} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="section pad">
        <div className="wrap">
          <span className="tag">D.04 The repository</span>
          <h2>Contracts, estimator, publisher, this site</h2>
          <div className="rows" style={{ marginTop: 18 }}>
            <div><span>contracts</span><span>Solidity and Foundry: the oracle, the feed adapter, the demo vault, with unit and fuzz tests at full line coverage.</span></div>
            <div><span>estimator</span><span>TypeScript: data capture, the model, the backtest, the lender analysis and the publisher.</span></div>
            <div><span>site</span><span>This Next.js site. It reads the chain from your browser; no backend.</span></div>
          </div>
          <pre><code>{`pnpm install
pnpm contracts:setup && pnpm contracts:test   # Solidity tests
pnpm test                                     # estimator tests
pnpm --filter @prevu/site dev                 # this site on localhost:3000`}</code></pre>
          <div className="row-btns"><a className="btn" href={REPO}>Open the repository</a></div>
        </div>
      </section>
    </>
  );
}
