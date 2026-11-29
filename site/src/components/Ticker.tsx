import { STOCKS } from "@/lib/stocks";

/** A neutral initial badge and the company name. No company logos: they are trademarks, and the quest rules forbid
 *  implying endorsement by the companies. */
export function Ticker({ s, name = true }: { s: string; name?: boolean }) {
  return (
    <span className="ticker">
      <span className="badge" aria-hidden="true">{s.slice(0, 1)}</span>
      <span className="tk">
        <b>{s}</b>
        {name && <small>{STOCKS[s]}</small>}
      </span>
    </span>
  );
}
