"use client";
import { useState } from "react";
import { ClosureChart } from "./ClosureChart";
import { closureName, LIVE, unix, type LiveClosure } from "@/lib/data";

const SYMBOL = "SNDK"; // the same stock in every closure, so the replays compare like with like

/** What each live closure showed, in a sentence, with its numbers read from the scored results. */
function lesson(c: LiveClosure) {
  const h = c.byHoursBeforeReopen;
  if (c.label.startsWith("thanksgiving"))
    return "The hatched stretch is a publisher outage: the computer running it slept. It has run on a server since.";
  const late = ["0-1h", "1-6h", "6-12h"].map((k) => h[k]).filter(Boolean);
  const n = late.reduce((a, s) => a + s!.estimates, 0);
  const lateCloser = Math.round(late.reduce((a, s) => a + s!.beatFrozenPct * s!.estimates, 0) / n);
  const early = h["24-48h"];
  return `A mixed result. More than a day before the reopen, the estimate was closer than the official price only ${Math.round(early!.beatFrozenPct)}% of the time; in the last 12 hours it was closer ${lateCloser}% of the time. Every reopen still landed inside the safe range.`;
}

export function Replay() {
  const [k, setK] = useState(LIVE.length - 1);
  const c = LIVE[k]!;
  const o = c.overall;
  return (
    <div>
      <div className="toggle" role="group" aria-label="Which closure">
        {LIVE.map((x, j) => (
          <button key={x.label} type="button" aria-pressed={j === k} onClick={() => setK(j)}>{closureName(x)}</button>
        ))}
      </div>
      <ClosureChart
        key={c.label} symbol={SYMBOL} points={c.series[SYMBOL]!} frozen={c.frozen[SYMBOL]!} reopen={c.reopen[SYMBOL]} explain
        close={unix(c.closure.close)} reopenAt={unix(c.closure.reopen)} caption={lesson(c)}
      />
      <div className="stats" style={{ marginTop: 30 }}>
        <div><b className="num">{o.estimates}</b><span>estimates published live, across all 10 stocks</span></div>
        <div><b className="num">{o.inBandPct}%</b><span>had the reopen inside their safe range</span></div>
        <div><b className="num">{Math.round(o.beatFrozenPct)}%</b><span>were closer to the reopen than the official price</span></div>
        <div><b className="num">{(o.medianAbsErrBps / 100).toFixed(2)}%</b><span>typical distance from the reopen, against {(o.medianAbsFrozenErrBps / 100).toFixed(2)}% for the official price</span></div>
      </div>
    </div>
  );
}
