"use client";
import { useState } from "react";
import { ClosureChart } from "./ClosureChart";
import { unix, type LiveClosure } from "@/lib/data";
import { named } from "@/lib/stocks";
import { Logo } from "./Ticker";

export function ClosurePicker({ c, start = "SNDK" }: { c: LiveClosure; start?: string }) {
  const syms = Object.keys(c.series).filter((s) => c.series[s]!.length);
  const [s, setS] = useState(start);
  const st = c.bySymbol[s]!;
  return (
    <div>
      <div className="seg" role="group" aria-label="Stock" style={{ margin: "14px 0 8px" }}>
        {syms.map((x) => <button key={x} type="button" aria-pressed={s === x} onClick={() => setS(x)}><Logo s={x} size={14} />{x}</button>)}
      </div>
      <ClosureChart symbol={s} points={c.series[s]!} frozen={c.frozen[s]!} reopen={c.reopen[s]} close={unix(c.closure.close)} reopenAt={unix(c.closure.reopen)} height={320} />
      <p className="note">
        {named(s)}: {st.estimates} estimates, {st.inBandPct}% had the reopen inside the safe range, {st.beatFrozenPct}% were closer than the frozen price;
        typical error {(st.medianAbsErrBps / 100).toFixed(2)}% against {(st.medianAbsFrozenErrBps / 100).toFixed(2)}% for the frozen price.
      </p>
    </div>
  );
}
