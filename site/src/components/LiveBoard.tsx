"use client";
import { useEffect, useMemo, useState } from "react";
import { ClosureChart, type Point } from "./ClosureChart";
import { useNow } from "./useNow";
import { D, EXPLORER, history, snapshot, SYMBOLS, type Snapshot, type Sym } from "@/lib/chain";
import { closureName, LIVE, unix } from "@/lib/data";
import { marketAt, nyTime } from "@/lib/market";
import { usd } from "@/lib/site";
import { named } from "@/lib/stocks";
import { Ticker } from "./Ticker";

const MAX_AGE = 3 * 3600; // the feed refuses an estimate older than this

const ago = (s: number) => (s < 90 ? "just now" : s < 5400 ? `${Math.round(s / 60)} min ago` : s < 86400 * 2 ? `${(s / 3600).toFixed(1)} h ago` : `${Math.round(s / 86400)} days ago`);

export function LiveBoard() {
  const now = useNow(15_000);
  const [snap, setSnap] = useState<Snapshot[] | null>(null);
  const [err, setErr] = useState(false);
  const [sel, setSel] = useState<Sym>("MSTR");
  const [hist, setHist] = useState<Point[] | null>(null);

  useEffect(() => {
    let live = true;
    const load = () => snapshot().then((s) => live && (setSnap(s), setErr(false))).catch(() => live && setErr(true));
    load();
    const id = setInterval(load, 60_000);
    return () => { live = false; clearInterval(id); };
  }, []);

  const m = now === null ? null : marketAt(now);
  const closed = m?.closed ? m.window : null;
  const latestScored = LIVE.at(-1);
  const row = snap?.find((s) => s.symbol === sel);

  useEffect(() => {
    if (!closed || !row) return;
    let live = true;
    history(sel, row.round, closed.close).then((h) => live && setHist(h.map((e) => [e.asOf, e.fair, e.lower, e.upper] as Point))).catch(() => live && setHist([]));
    return () => { live = false; };
    // re-read when a new round lands
  }, [sel, row?.round, closed?.close]); // eslint-disable-line react-hooks/exhaustive-deps

  const rows = useMemo(() => (snap ?? []).map((s) => {
    const fresh = !!closed && s.asOf >= closed.close && now !== null && now - s.asOf <= MAX_AGE;
    return { ...s, fresh, gap: ((s.fair - s.official) / s.official) * 100 };
  }), [snap, closed, now]);

  return (
    <>
      <div className="tablewrap nowrap" aria-busy={!snap}>
        <table>
          <caption className="sr">Latest Prevu estimate and official price for each stock</caption>
          <thead>
            <tr>
              <th>Stock</th>
              <th className="n">Official feed</th>
              <th className="n">Prevu estimate</th>
              <th className="n">Safe range, low</th>
              <th className="n">Safe range, high</th>
              <th className="n">Estimate vs official</th>
              <th>Estimated</th>
              <th>Lenders read</th>
            </tr>
          </thead>
          <tbody>
            {!snap && (
              <tr><td colSpan={8} className="mute">{err ? "Couldn't reach Base Sepolia; retrying every minute." : "Reading Base Sepolia…"}</td></tr>
            )}
            {rows.map((r) => (
              <tr key={r.symbol} className="pick" aria-selected={sel === r.symbol} tabIndex={0}
                onClick={() => setSel(r.symbol)} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), setSel(r.symbol))}>
                <td><Ticker s={r.symbol} /></td>
                <td className="n">{usd(r.official)}</td>
                <td className="n" style={{ color: closed ? undefined : "var(--mute)" }}>{usd(r.fair)}</td>
                <td className="n" style={{ color: closed ? "var(--band-ink)" : "var(--mute)" }}>{usd(r.lower)}</td>
                <td className="n" style={{ color: closed ? undefined : "var(--mute)" }}>{usd(r.upper)}</td>
                <td className="n">{closed ? `${r.gap >= 0 ? "+" : ""}${r.gap.toFixed(2)}%` : "–"}</td>
                <td className="mute small">{now !== null ? ago(now - r.asOf) : ""}</td>
                <td>
                  {closed
                    ? r.fresh ? <span className="status on">Prevu, low end of range</span> : <span className="status off">Nothing: feed halts</span>
                    : <span className="status">Official price</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="note">
        {closed
          ? `Market closed until ${nyTime(closed.reopen, true)} ET. The official feed is frozen at Friday's close; lenders on Prevu's feed read the low end of its safe range. Estimates older than 3 hours are refused, so a stale estimate can't be used either. Select a stock to see its closure so far.`
          : "Market open: Prevu's feed passes the official price straight through. The Prevu columns show the last estimate of the most recent closure."}
      </p>

      <div style={{ marginTop: 34 }}>
        {closed && row && hist && hist.length > 0 && (
          <>
            <h3>{named(sel)} this closure, live</h3>
            <ClosureChart symbol={sel} points={hist} frozen={row.official} close={closed.close} reopenAt={closed.reopen}
              caption={`Every estimate published on-chain for ${sel} since the close, read from the Prevu oracle on Base Sepolia.`} />
          </>
        )}
        {closed && row && hist === null && <p className="mute">Reading {sel}&apos;s estimates…</p>}
        {!closed && latestScored && latestScored.series[sel] && (
          <>
            <h3>{named(sel)} over the last scored closure, {closureName(latestScored)}</h3>
            <ClosureChart symbol={sel} points={latestScored.series[sel]!} frozen={latestScored.frozen[sel]!} reopen={latestScored.reopen[sel]}
              close={unix(latestScored.closure.close)} reopenAt={unix(latestScored.closure.reopen)}
              caption="Every estimate published live during the closure, with the first official price after the reopen." />
          </>
        )}
      </div>

      <details style={{ marginTop: 18 }}>
        <summary className="small" style={{ cursor: "pointer" }}>Contracts behind this table</summary>
        <div className="tablewrap">
          <table>
            <thead><tr><th>Stock</th><th>Prevu feed (lower band)</th><th>Official feed (replay)</th></tr></thead>
            <tbody>
              {SYMBOLS.map((s) => (
                <tr key={s}>
                  <td><Ticker s={s} /></td>
                  <td><a className="addr" href={`${EXPLORER}/address/${D[s].prevuLower}#readContract`}>{D[s].prevuLower}</a></td>
                  <td><a className="addr" href={`${EXPLORER}/address/${D[s].officialReplay}#readContract`}>{D[s].officialReplay}</a></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}
