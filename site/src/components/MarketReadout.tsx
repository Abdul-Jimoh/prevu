"use client";
import { countdown, marketAt, nyTime } from "@/lib/market";
import { useNow } from "./useNow";

export function MarketReadout() {
  const now = useNow();
  if (now === null) return <div className="readout" aria-hidden="true">&nbsp;<br />&nbsp;<br />&nbsp;</div>;
  const m = marketAt(now);
  return (
    <div className="readout" role="status" aria-live="off">
      {m.closed ? (
        <>
          <b>US market closed{m.window.holiday ? " (holiday)" : ""}</b><br />
          Reopens in {countdown(m.window.reopen - now)}<br />
        </>
      ) : (
        <>
          <b>US market open</b><br />
          {m.next ? <>Closes in {countdown(m.next.close - now)}</> : <>Next close not scheduled</>}<br />
        </>
      )}
      New York {nyTime(now)}
    </div>
  );
}
