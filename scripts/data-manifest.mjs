// Writes data/MANIFEST.sha256 (sha256sum format) for every file under data/raw, or checks the files against it.
// The raw snapshot is published as a GitHub release asset; this manifest, kept in git, pins exactly what the
// backtest ran on. Usage: node scripts/data-manifest.mjs [--check]
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = "data/raw";
const OUT = "data/MANIFEST.sha256";
const walk = (d) => readdirSync(d).sort().flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
const sha = (f) => createHash("sha256").update(readFileSync(f)).digest("hex");

if (process.argv.includes("--check")) {
  const lines = readFileSync(OUT, "utf8").trim().split("\n");
  const bad = lines.filter((l) => { const [h, f] = l.split(/  /); try { return sha(join("data", f)) !== h; } catch { return true; } });
  for (const l of bad) console.error(`mismatch or missing: ${l.split(/  /)[1]}`);
  // Loaders read whole directories, so a file that isn't listed would change results too.
  const listed = new Set(lines.map((l) => l.split(/  /)[1]));
  const extra = walk(ROOT).filter((f) => !f.endsWith("_state.json")).map((f) => relative("data", f)).filter((f) => !listed.has(f));
  for (const f of extra) console.error(`not in manifest: ${f}`);
  console.log(`${lines.length - bad.length}/${lines.length} listed files match, ${extra.length} unlisted files`);
  process.exit(bad.length || extra.length ? 1 : 0);
}
const files = walk(ROOT).filter((f) => !f.endsWith("_state.json"));
writeFileSync(OUT, files.map((f) => `${sha(f)}  ${relative("data", f)}`).join("\n") + "\n");
console.log(`${files.length} files → ${OUT}`);
