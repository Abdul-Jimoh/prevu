import { LOGOS } from "@/lib/logos";
import { STOCKS } from "@/lib/stocks";

/** The company's mark in one colour, to identify the stock at a glance. Decorative: the symbol and name sit beside it. */
export function Logo({ s, size = 16 }: { s: string; size?: number }) {
  const l = LOGOS[s];
  if (!l) return null;
  return (
    <svg width={size} height={size} viewBox={l.viewBox} aria-hidden="true" focusable="false" fill="currentColor" fillRule={l.evenodd ? "evenodd" : undefined}>
      <path d={l.d} />
    </svg>
  );
}

/** The company's mark, the symbol and the company name. */
export function Ticker({ s, name = true }: { s: string; name?: boolean }) {
  return (
    <span className="ticker">
      <span className="badge"><Logo s={s} /></span>
      <span className="tk">
        <b>{s}</b>
        {name && <small>{STOCKS[s]}</small>}
      </span>
    </span>
  );
}
