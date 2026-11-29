import backtestJson from "@/data/backtest.json";
import lenderJson from "@/data/lender.json";
import liveJson from "@/data/live.json";
import type { Point } from "@/components/ClosureChart";

export type Stats = { estimates: number; inBandPct: number; beatFrozenPct: number; medianAbsErrBps: number; medianAbsFrozenErrBps: number; medianBandWidthPct: number };
export type LiveClosure = {
  label: string; closure: { close: string; reopen: string; kind: string };
  overall: Stats; byHoursBeforeReopen: Record<string, Stats>; bySymbol: Record<string, Stats>;
  last: { symbol: string; asOf: number; fair: number; lower: number; upper: number; frozen: number; reopen: number; errBps: number; frozenErrBps: number; inBand: boolean }[];
  series: Record<string, Point[]>; frozen: Record<string, number>; reopen: Record<string, number>;
};
export const LIVE = liveJson as unknown as LiveClosure[];
export const BACKTEST = backtestJson;
export const LENDER = lenderJson;
export const unix = (iso: string) => Date.parse(iso) / 1000;
export const closureName = (c: LiveClosure) =>
  c.label.startsWith("thanksgiving") ? "Thanksgiving 2026" : `Weekend of ${new Date(unix(c.closure.close) * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" })}`;
export const THANKSGIVING = LIVE.find((l) => l.label.startsWith("thanksgiving"))!;
export const bt = (h: number) => BACKTEST.byHoursBeforeReopen.find((r) => r.h === h)!;
export const lenderAt = (h: number) => LENDER.byHoursBeforeReopen.find((r) => r.hoursBeforeReopen === h)!;
