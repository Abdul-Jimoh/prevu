"use client";
import { useEffect, useState } from "react";
import { D, EXPLORER, vaultPrices } from "@/lib/chain";
import { usd } from "@/lib/site";

type V = Awaited<ReturnType<typeof vaultPrices>>;

/** The two MSTR demo vaults on Base Sepolia, read live: same code, same 70% limit, different price feed. */
export function VaultLive() {
  const [v, setV] = useState<V | null>(null);
  const [err, setErr] = useState(false);
  const [shares, setShares] = useState(10);
  useEffect(() => {
    let live = true;
    const load = () => vaultPrices().then((r) => live && (setV(r), setErr(false))).catch(() => live && setErr(true));
    load();
    const id = setInterval(load, 60_000);
    return () => { live = false; clearInterval(id); };
  }, []);

  const cell = (label: string, addr: string, price: number | null | undefined, refusal: string) => (
    <div className="card">
      <span className="tag">{label}</span>
      <p className="mute small" style={{ marginTop: 12 }}>Values each MSTR at</p>
      <p className="num" style={{ fontSize: 30, fontWeight: 500, margin: 0 }}>{price === undefined ? "…" : price === null ? "Refuses" : `$${usd(price)}`}</p>
      <p className="mute small" style={{ marginTop: 14 }}>Lends at most, on {shares} MSTR</p>
      <p className="num" style={{ fontSize: 30, fontWeight: 500, margin: 0 }}>{price === undefined ? "…" : price === null ? "$0" : `$${usd(price * shares * (v?.ltv ?? 0.7), 0)}`}</p>
      {price === null && <p className="small mute" style={{ marginTop: 10 }}>{refusal}</p>}
      <p className="small" style={{ marginTop: 14, marginBottom: 0 }}><a href={`${EXPLORER}/address/${addr}#readContract`}>Vault contract</a></p>
    </div>
  );

  return (
    <div>
      <div className="seg" role="group" aria-label="Collateral deposited" style={{ marginTop: 18 }}>
        {[1, 10, 100].map((n) => (
          <button key={n} type="button" aria-pressed={shares === n} onClick={() => setShares(n)}>{n} MSTR</button>
        ))}
      </div>
      <div className="two">
        {cell("Vault on the official feed", D.vaultFrozenFeed, err ? undefined : v?.frozen, "The official feed is too old for this vault (over 90 hours).")}
        {cell("Vault on Prevu", D.vaultPrevu, err ? undefined : v?.prevu, "No fresh estimate, so the vault halts instead of guessing. It resumes with the next estimate or the reopen.")}
      </div>
      <p className="note">
        {err ? "Couldn't reach Base Sepolia just now; retrying every minute." : "Read from Base Sepolia every minute. Both vaults run the same code with a 70% limit; only the price feed differs. While the market is open, both read the official price."}
      </p>
    </div>
  );
}
