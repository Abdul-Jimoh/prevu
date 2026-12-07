"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { nyTime } from "@/lib/market";
import { usd } from "@/lib/site";
import { named } from "@/lib/stocks";

/** [asOf, fair, lower, upper] */
export type Point = [number, number, number, number];

type Props = {
  symbol: string;
  points: Point[];
  frozen: number;
  close: number;
  reopenAt: number;
  reopen?: number; // the first official price after the reopen, once known
  height?: number;
  lend?: { shares: number; ltv: number }; // show what each vault would lend at the cursor
  caption?: string;
  explain?: boolean; // spell out what each mark means, for first-time readers
};

const GAP = 2 * 3600; // a stretch this long without an estimate is drawn as an outage

function ticks(lo: number, hi: number, n = 4) {
  const raw = (hi - lo) / n, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) out.push(+v.toFixed(6));
  return out;
}

export function ClosureChart({ symbol, points, frozen, close, reopenAt, reopen, height = 380, lend, caption, explain }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  const [i, setI] = useState(points.length - 1);
  useEffect(() => setI(points.length - 1), [points]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(e!.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const narrow = w < 560;
  const H = narrow ? Math.min(height, 300) : height;
  const m = { l: narrow ? 8 : 12, r: narrow ? 52 : 132, t: 26, b: 34 };
  const end = reopen !== undefined ? reopenAt : Math.min(reopenAt, Math.max(points.at(-1)?.[0] ?? reopenAt, close + 3600));

  const geo = useMemo(() => {
    const vals = points.flatMap((p) => [p[2], p[3]]).concat(frozen, reopen ?? frozen);
    let lo = Math.min(...vals), hi = Math.max(...vals);
    const padY = (hi - lo) * 0.08 || hi * 0.01;
    lo -= padY; hi += padY;
    const x = (t: number) => m.l + ((t - close) / (end - close)) * (w - m.l - m.r);
    const y = (v: number) => m.t + ((hi - v) / (hi - lo)) * (H - m.t - m.b);
    const gaps: [number, number][] = [];
    let prev = close;
    for (const p of points) { if (p[0] - prev > GAP) gaps.push([prev, p[0]]); prev = p[0]; }
    return { lo, hi, x, y, gaps };
  }, [points, frozen, reopen, close, end, w, H, m.l, m.r, m.t, m.b]);

  if (!points.length) return <div className="note">No estimates in this closure yet.</div>;
  const { x, y, lo, hi, gaps } = geo;
  const cur = points[Math.min(i, points.length - 1)]!;
  const band = points.map((p) => `${x(p[0])},${y(p[3])}`).join(" ") + " " + [...points].reverse().map((p) => `${x(p[0])},${y(p[2])}`).join(" ");
  const fair = points.map((p) => `${x(p[0])},${y(p[1])}`).join(" ");
  const low = points.map((p) => `${x(p[0])},${y(p[2])}`).join(" ");
  const lx = x(end) + 10;
  // Direct labels at the right edge, nudged apart so they never overlap.
  const endLabels = [
    { text: `Official $${usd(frozen)}`, v: frozen, fill: "var(--mute)" },
    ...(reopen !== undefined ? [{ text: `Reopen $${usd(reopen)}`, v: reopen, fill: "var(--ink)" }] : []),
    { text: `Safe value $${usd(points.at(-1)![2])}`, v: points.at(-1)![2], fill: "var(--ink)" },
  ].map((l) => ({ ...l, y: y(l.v) + 4 })).sort((a, b) => a.y - b.y);
  for (let k = 1; k < endLabels.length; k++) endLabels[k]!.y = Math.max(endLabels[k]!.y, endLabels[k - 1]!.y + 16);
  const inBand = reopen !== undefined && reopen >= points.at(-1)![2] && reopen <= points.at(-1)![3];

  const onMove = (ev: React.PointerEvent<SVGSVGElement>) => {
    // in viewBox units, so it stays right when the page is zoomed and the drawn width differs from w
    const r = ev.currentTarget.getBoundingClientRect(), px = ((ev.clientX - r.left) * w) / r.width;
    let best = 0;
    for (let k = 0; k < points.length; k++) if (Math.abs(x(points[k]![0]) - px) < Math.abs(x(points[best]![0]) - px)) best = k;
    setI(best);
  };

  const summary = `${symbol}: official price frozen at ${usd(frozen)}. ${points.length} Prevu estimates; the last, ${usd(points.at(-1)![1])}, band ${usd(points.at(-1)![2])} to ${usd(points.at(-1)![3])}.${reopen !== undefined ? ` Reopened at ${usd(reopen)}, ${inBand ? "inside" : "outside"} the band.` : ""}`;

  return (
    <figure style={{ margin: 0 }}>
      {explain ? (
        <div className="explain" aria-hidden="true">
          <div><i className="l-frozen" /><b>Official price</b><span>Stuck at the last close until the market reopens. What lenders read today.</span></div>
          <div><i className="l-fair" /><b>Prevu estimate</b><span>Its best guess at what the stock is worth right now, updated every 30 minutes.</span></div>
          <div><i className="l-band" /><b>Safe range</b><span>Where the stock will most likely reopen. Wider means less sure.</span></div>
          <div><i className="l-low" /><b>Safe value</b><span>The bottom of the range. A lender on Prevu counts each token as worth this.</span></div>
          {reopen !== undefined && <div><i className="l-dot" /><b>Reopen</b><span>Where the stock actually opened: the test for every line.</span></div>}
        </div>
      ) : (
        <div className="legend" aria-hidden="true">
          <span><i className="l-frozen" />Official price (frozen)</span>
          <span><i className="l-fair" />Prevu estimate</span>
          <span><i className="l-band" />Safe range</span>
          <span><i className="l-low" />Safe value</span>
          {reopen !== undefined && <span><i className="l-dot" />Reopen</span>}
        </div>
      )}
      <div ref={box} className="chart" style={{ height: H }}>
        {w > 0 && (
          <svg viewBox={`0 0 ${w} ${H}`} role="img" aria-label={summary} onPointerMove={onMove} style={{ touchAction: "pan-y" }}>
            <defs>
              <pattern id={`hatch-${symbol}`} width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <line x1="0" y1="0" x2="0" y2="8" stroke="var(--rule)" strokeWidth="2" />
              </pattern>
            </defs>
            {ticks(lo, hi).map((v) => (
              <g key={v}>
                <line x1={0} x2={w} y1={y(v)} y2={y(v)} stroke="var(--rule)" />
                <text x={w - 2} y={y(v) - 5} textAnchor="end" fill="var(--mute)">${usd(v, v >= 100 ? 0 : 2)}</text>
              </g>
            ))}
            {gaps.map(([a, b]) => (
              <g key={a}>
                <rect x={x(a)} y={m.t} width={Math.max(0, x(b) - x(a))} height={H - m.t - m.b} fill={`url(#hatch-${symbol})`} />
                {x(b) - x(a) > 70 && <text x={x(a) + 6} y={H - m.b - 10} fill="var(--mute)">No estimate</text>}
              </g>
            ))}
            <polygon points={band} fill="var(--band-fill)" />
            <polyline points={low} fill="none" stroke="var(--band-ink)" strokeWidth="2" strokeLinejoin="round" />
            <line x1={x(close)} x2={x(end)} y1={y(frozen)} y2={y(frozen)} stroke="var(--frozen)" strokeWidth="2" strokeDasharray="6 5" />
            <polyline points={fair} fill="none" stroke="var(--ink)" strokeWidth="2" strokeLinejoin="round" />
            <line x1={x(cur[0])} x2={x(cur[0])} y1={m.t} y2={H - m.b} stroke="var(--mute)" strokeWidth="1" />
            <circle cx={x(cur[0])} cy={y(cur[1])} r="5" fill="var(--ink)" stroke="var(--bg)" strokeWidth="2" />
            {reopen !== undefined && <circle cx={x(end)} cy={y(reopen)} r="7" fill="var(--band-ink)" stroke="var(--bg)" strokeWidth="3" />}
            {!narrow && (
              <>
                {endLabels.map((l) => <text key={l.text} x={lx} y={l.y} fill={l.fill}>{l.text}</text>)}
              </>
            )}
            <text x={m.l} y={m.t - 10} fill="var(--mute)">{named(symbol)}</text>
            <text x={m.l} y={H - 10} fill="var(--mute)">{narrow ? "Close" : `Close, ${nyTime(close, true)} ET`}</text>
            <text x={x(end)} y={H - 10} textAnchor="end" fill="var(--mute)">
              {reopen !== undefined || end === reopenAt ? (narrow ? "Reopen" : `Reopen, ${nyTime(reopenAt, true)} ET`) : "Now"}
            </text>
          </svg>
        )}
      </div>
      <div className="scrub">
        <label className="sr" htmlFor={`scrub-${symbol}`}>Move through the closure</label>
        <input id={`scrub-${symbol}`} type="range" min={0} max={points.length - 1} value={i} onChange={(e) => setI(+e.target.value)}
          aria-valuetext={`${nyTime(cur[0], true)} New York: fair ${usd(cur[1])}`} />
        <span className="when">{nyTime(cur[0], true)} ET · {((reopenAt - cur[0]) / 3600).toFixed(1)} h before reopen</span>
      </div>
      <div className="readcells">
        <div><small>Official price</small><b>${usd(frozen)}</b></div>
        <div><small>Prevu estimate</small><b>${usd(cur[1])}</b></div>
        <div><small>Safe value (lenders use)</small><b>${usd(cur[2])}</b></div>
        <div><small>{reopen !== undefined ? "Reopened at" : "Estimate vs official"}</small><b>{reopen !== undefined ? `$${usd(reopen)}` : `${cur[1] >= frozen ? "+" : ""}${(((cur[1] - frozen) / frozen) * 100).toFixed(2)}%`}</b></div>
        {lend && (
          <>
            <div><small>Lent on {lend.shares} shares, official price</small><b>${usd(frozen * lend.shares * lend.ltv, 0)}</b></div>
            <div><small>Lent on {lend.shares} shares, Prevu</small><b>${usd(cur[2] * lend.shares * lend.ltv, 0)}</b></div>
          </>
        )}
      </div>
      {reopen !== undefined && (
        <p className="verdict" aria-live="polite">
          {(() => {
            const off = (v: number) => `${Math.abs(((v - reopen) / reopen) * 100).toFixed(2)}% ${v > reopen ? "more" : "less"} than it turned out to be worth`;
            const over = cur[2] > reopen;
            return `At this moment a lender on the official price counted each ${symbol} token as $${usd(frozen)}, ${off(frozen)}. A lender on Prevu counted it as $${usd(cur[2])}, ${off(cur[2])}${over ? ": over-valued, the case the safe value is built to keep rare." : ", so the loan stayed covered."}`;
          })()}
        </p>
      )}
      {caption && <figcaption className="note">{caption}</figcaption>}
    </figure>
  );
}
