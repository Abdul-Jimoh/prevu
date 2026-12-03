"use client";
import { useEffect, useState } from "react";
import { D, EXPLORER, vaultPrices } from "@/lib/chain";
import { marketAt } from "@/lib/market";
import { usd } from "@/lib/site";
import { useNow } from "./useNow";

type V = Awaited<ReturnType<typeof vaultPrices>>;
const unit = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const roughly = (s: number) => { const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), mi = Math.ceil((s % 3600) / 60); return d ? `${unit(d, "day")} ${unit(h, "hour")}` : h ? `${unit(h, "hour")} ${unit(mi, "minute")}` : unit(mi, "minute"); };

/** The two MSTR demo vaults on Base Sepolia, read live: same code, same 70% limit, different price feed. */
export function VaultLive() {
  const [v, setV] = useState<V | null>(null);
  const [err, setErr] = useState(false);
  const [shares, setShares] = useState(10);
  const now = useNow(30_000);
  const m = now === null ? null : marketAt(now);
  useEffect(() => {
    let live = true;
    const load = () => vaultPrices().then((r) => live && (setV(r), setErr(false))).catch(() => live && setErr(true));
    load();
    const id = setInterval(load, 60_000);
    return () => { live = false; clearInterval(id); };
  }, []);

  const ltv = v?.ltv ?? 0.7;
  const lend = (p: number | null | undefined) => (p ? p * shares * ltv : 0);
  const max = Math.max(lend(v?.frozen), lend(v?.prevu), 1);
  const row = (label: string, sub: string, addr: string, p: number | null | undefined, us: boolean) => (
    <div>
      <span className="lbl">{label}<small>{p === undefined ? "Reading…" : p === null ? "Refuses to price: no fresh estimate, so it halts" : `values MSTR at $${usd(p)} · `}{p ? <a href={`${EXPLORER}/address/${addr}#readContract`}>{sub}</a> : null}</small></span>
      <span className="track"><span className={`fill ${us ? "us" : ""}`} style={{ width: `${(100 * lend(p)) / max}%`, display: "block" }} /></span>
      <span className="v">${usd(lend(p), 0)}</span>
    </div>
  );

  return (
    <div>
      {m && (
        <p className="vault-state">
          {m.closed
            ? `The US market is closed, so the two vaults now disagree. The official price is frozen; the Prevu vault values MSTR at Prevu's safe value. It reopens in ${roughly(m.window.reopen - now!)}.`
            : `The US market is open, so both vaults read the same official price and lend the same. They split when it closes${m.next ? `, in ${roughly(m.next.close - now!)}` : ""}: from then on the official price is frozen and only the Prevu vault follows the stock.`}
        </p>
      )}
      <div className="toggle" role="group" aria-label="Strategy (MSTR) tokens deposited">
        {[1, 10, 100].map((n) => (
          <button key={n} type="button" aria-pressed={shares === n} onClick={() => setShares(n)}>Deposit {n} MSTR</button>
        ))}
      </div>
      <div className="bars" aria-live="polite">
        {row("Vault on the official price", "contract", D.vaultFrozenFeed, err ? undefined : v?.frozen, false)}
        {row("Vault on Prevu", "contract", D.vaultPrevu, err ? undefined : v?.prevu, true)}
      </div>
      <p className="note">
        {err
          ? "Couldn't reach Base Sepolia just now; retrying every minute."
          : "The most each vault would lend, read from Base Sepolia every minute. If Prevu has no fresh estimate, its vault stops lending instead of guessing."}
      </p>
    </div>
  );
}
