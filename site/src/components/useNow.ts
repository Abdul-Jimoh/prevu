"use client";
import { useEffect, useState } from "react";

/** Unix seconds, ticking every `ms`; null until mounted so static HTML never shows a stale clock. */
export function useNow(ms = 1000) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now() / 1000);
    const id = setInterval(() => setNow(Date.now() / 1000), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}
