import windows from "@/data/windows.json";

/** [close, reopen, holiday] in unix seconds: the same NYSE closed windows the oracle holds on-chain. */
export type Window = { close: number; reopen: number; holiday: boolean };
export const WINDOWS: Window[] = (windows as [number, number, number][]).map(([close, reopen, h]) => ({ close, reopen, holiday: h === 1 }));

export type MarketState =
  | { closed: true; window: Window }
  | { closed: false; next: Window | undefined; last: Window | undefined };

export function marketAt(t: number): MarketState {
  const w = WINDOWS.find((x) => t >= x.close && t < x.reopen);
  if (w) return { closed: true, window: w };
  return { closed: false, next: WINDOWS.find((x) => x.close > t), last: [...WINDOWS].reverse().find((x) => x.reopen <= t) };
}

export function countdown(seconds: number) {
  const s = Math.max(0, Math.floor(seconds));
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const hms = [h, m, r].map((x) => String(x).padStart(2, "0")).join(":");
  return d ? `${d}d ${hms}` : hms;
}

export const nyTime = (t: number, withDay = false) =>
  new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hour12: false,
    ...(withDay ? { weekday: "short", month: "short", day: "numeric" } : {}),
  }).format(new Date(t * 1000));

/** Theme script run before first paint: night while the market is closed, unless the reader picked one. */
export const THEME_SCRIPT = `(()=>{try{var p=localStorage.getItem("prevu-theme");var t=Date.now()/1e3,w=${JSON.stringify(windows)};var c=w.some(function(x){return t>=x[0]&&t<x[1]});document.documentElement.dataset.theme=p==="day"||p==="night"?p:(c?"night":"day");document.documentElement.dataset.market=c?"closed":"open";document.documentElement.classList.add("js")}catch(e){}})()`;
