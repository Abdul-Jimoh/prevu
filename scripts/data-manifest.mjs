// Writes data/MANIFEST.sha256 (sha256sum format) for every file under data/raw, or checks the files against it.
// The raw snapshot is published as a GitHub release asset; this manifest, kept in git, pins exactly what the
// backtest ran on. Two folders are listed but not in the release, and the check reports them separately when absent:
// raw/hl (Hyperliquid's candles: their data, not ours to redistribute) and raw/pools/_old_gt (early GeckoTerminal
// discovery pages; nothing reads them). Usage: node scripts/data-manifest.mjs [--check]
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = "data/raw";
const OUT = "data/MANIFEST.sha256";
const walk = (d) => readdirSync(d).sort().flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
const NOT_RELEASED = { "raw/hl/": "Hyperliquid candle", "raw/pools/_old_gt/": "GeckoTerminal discovery" };
const sha = (f) => createHash("sha256").update(readFileSync(f)).digest("hex");

if (process.argv.includes("--check")) {
  const lines = readFileSync(OUT, "utf8").trim().split("\n");
  const unreleased = (f) => Object.keys(NOT_RELEASED).find((p) => f.startsWith(p));
  const hlAbsent = lines.filter((l) => unreleased(l.split(/  /)[1]) && !existsSync(join("data", l.split(/  /)[1])));
  const absent = new Set(hlAbsent);
  const bad = lines.filter((l) => { if (absent.has(l)) return false; const [h, f] = l.split(/  /); try { return sha(join("data", f)) !== h; } catch { return true; } });
  for (const l of bad) console.error(`mismatch or missing: ${l.split(/  /)[1]}`);
  for (const [p, what] of Object.entries(NOT_RELEASED)) {
    const n = hlAbsent.filter((l) => l.split(/  /)[1].startsWith(p)).length;
    if (n) console.log(`${n} ${what} files absent (not in the release; see the README)`);
  }
  // Loaders read whole directories, so a file that isn't listed would change results too.
  const listed = new Set(lines.map((l) => l.split(/  /)[1]));
  const extra = walk(ROOT).filter((f) => !f.endsWith("_state.json")).map((f) => relative("data", f)).filter((f) => !listed.has(f));
  for (const f of extra) console.error(`not in manifest: ${f}`);
  console.log(`${lines.length - bad.length - hlAbsent.length}/${lines.length - hlAbsent.length} present files match, ${extra.length} unlisted files`);
  process.exit(bad.length || extra.length ? 1 : 0);
}
const files = walk(ROOT).filter((f) => !f.endsWith("_state.json"));
writeFileSync(OUT, files.map((f) => `${sha(f)}  ${relative("data", f)}`).join("\n") + "\n");
console.log(`${files.length} files → ${OUT}`);
