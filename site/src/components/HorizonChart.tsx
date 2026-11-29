"use client";
import { useEffect, useRef, useState } from "react";
import { hLabel } from "@/lib/site";

export type HRow = { h: number; prevu: number; frozen: number; note?: string };

/** Typical error by hours before the reopen: Prevu against the frozen price. One axis, two series, labelled. */
export function HorizonChart({ rows, unit = "%" }: { rows: HRow[]; unit?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setW(e!.contentRect.width));
    if (box.current) ro.observe(box.current);
    return () => ro.disconnect();
  }, []);
  const H = 300, m = { l: 8, r: w < 560 ? 12 : 120, t: 20, b: 40 };
  const hi = Math.max(...rows.flatMap((r) => [r.prevu, r.frozen])) * 1.15;
  const x = (i: number) => m.l + 20 + (i / (rows.length - 1)) * (w - m.l - m.r - 40);
  const y = (v: number) => m.t + (1 - v / hi) * (H - m.t - m.b);
  const line = (k: "prevu" | "frozen") => rows.map((r, i) => `${x(i)},${y(r[k])}`).join(" ");
  const step = hi > 0.4 ? 0.1 : 0.05;
  const grid = Array.from({ length: Math.floor(hi / step) + 1 }, (_, i) => +(i * step).toFixed(2));
  const last = rows.length - 1;
  const cur = hover ?? last;
  return (
    <figure style={{ margin: 0 }}>
      <div className="legend" aria-hidden="true">
        <span><i className="l-frozen" />Frozen official price</span>
        <span><i className="l-fair" />Prevu</span>
      </div>
      <div ref={box} className="chart" style={{ height: H }}>
        {w > 0 && (
          <svg viewBox={`0 0 ${w} ${H}`} role="img" aria-label="Typical error by hours before the reopen; the table below has the values"
            onPointerLeave={() => setHover(null)}>
            {grid.map((v) => (
              <g key={v}>
                <line x1={0} x2={w} y1={y(v)} y2={y(v)} stroke="var(--rule)" />
                <text x={w - 2} y={y(v) - 5} textAnchor="end" fill="var(--mute)">{v.toFixed(2)}{unit}</text>
              </g>
            ))}
            <line x1={x(cur)} x2={x(cur)} y1={m.t} y2={H - m.b} stroke="var(--mute)" />
            <polyline points={line("frozen")} fill="none" stroke="var(--frozen)" strokeWidth="2" strokeDasharray="6 5" />
            <polyline points={line("prevu")} fill="none" stroke="var(--ink)" strokeWidth="2" />
            {rows.map((r, i) => (
              <g key={r.h}>
                <circle cx={x(i)} cy={y(r.prevu)} r="5" fill="var(--band-ink)" stroke="var(--bg)" strokeWidth="2" />
                <text x={x(i)} y={H - 14} textAnchor="middle" fill="var(--mute)">{w < 560 && i % 2 && i !== last ? "" : hLabel(r.h)}</text>
                <rect x={x(i) - 24} y={0} width={48} height={H} fill="transparent" onPointerEnter={() => setHover(i)} />
              </g>
            ))}
            {w >= 560 && (
              <>
                <text x={x(last) + 14} y={y(rows[last]!.frozen) + 4} fill="var(--mute)">Frozen {rows[last]!.frozen.toFixed(2)}{unit}</text>
                <text x={x(last) + 14} y={y(rows[last]!.prevu) + 4} fill="var(--ink)">Prevu {rows[last]!.prevu.toFixed(2)}{unit}</text>
              </>
            )}
          </svg>
        )}
      </div>
      <p className="small mute" style={{ margin: "6px 0 0" }} aria-live="polite">
        {hLabel(rows[cur]!.h)} before the reopen: Prevu {rows[cur]!.prevu.toFixed(2)}{unit}, frozen price {rows[cur]!.frozen.toFixed(2)}{unit}{rows[cur]!.note ? `, ${rows[cur]!.note}` : ""}
      </p>
    </figure>
  );
}
