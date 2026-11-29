export const REPO = "https://github.com/Abdul-Jimoh/prevu";
export const usd = (v: number, d = 2) => v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
export const pct = (v: number, d = 1) => `${v.toFixed(d)}%`;
export const hLabel = (h: number) => (h < 1 ? `${Math.round(h * 60)} min` : `${h} h`);
