"use client";
import { useEffect, useState } from "react";
import { marketAt } from "@/lib/market";

type Pick = "auto" | "day" | "night";
const NEXT: Record<Pick, Pick> = { auto: "day", day: "night", night: "auto" };
const LABEL: Record<Pick, string> = { auto: "Theme: follows the market", day: "Theme: day", night: "Theme: night" };

/** Auto: night while the US market is closed, paper while it is open. */
export function ThemeToggle() {
  const [pick, setPick] = useState<Pick>("auto");
  useEffect(() => {
    const p = localStorage.getItem("prevu-theme");
    if (p === "day" || p === "night") setPick(p);
  }, []);
  useEffect(() => {
    const apply = () => {
      const closed = marketAt(Date.now() / 1000).closed;
      document.documentElement.dataset.theme = pick === "auto" ? (closed ? "night" : "day") : pick;
      document.documentElement.dataset.market = closed ? "closed" : "open";
    };
    apply();
    const id = setInterval(apply, 30_000);
    return () => clearInterval(id);
  }, [pick]);
  const cycle = () => {
    const n = NEXT[pick];
    setPick(n);
    if (n === "auto") localStorage.removeItem("prevu-theme");
    else localStorage.setItem("prevu-theme", n);
  };
  return <button type="button" className="themebtn" onClick={cycle}>{LABEL[pick]}</button>;
}
