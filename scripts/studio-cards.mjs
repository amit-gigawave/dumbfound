// One QR code per work for the printed cards. Each opens the 8th Wall scan app on
// that work's own link (?scan=<slug>), which can open that work only
// (docs/scan-8thwall.md). Cards printed earlier carry ?work=<slug>: still works.
//   node scripts/studio-cards.mjs --out "<folder>" [--base https://sculpted-india-ar.vercel.app] [<slug> ...]
// Writes <out>/qr/<slug>.png and <out>/cards.csv (slug,title,artist,url).
import QRCode from "qrcode";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";

const arg = (n, d) => { const i = process.argv.indexOf(n); return i > -1 ? process.argv[i + 1] : d; };
const OUT = resolve(arg("--out", ""));
if (!arg("--out")) throw new Error('usage: --out "<folder>" [--base <url>]');
const BASE = arg("--base", "https://sculpted-india-ar.vercel.app").replace(/\/$/, "");

const { sculptures } = await import(pathToFileURL(resolve("lib/sculptures.ts")).href);
const { getArtist } = await import(pathToFileURL(resolve("lib/artists.ts")).href);
const only = process.argv.slice(2).filter((a, i, all) => !a.startsWith("--") && !["--out", "--base"].includes(all[i - 1]));
const works = sculptures
  .filter((s) => s.modelUrl && (!only.length || only.includes(s.slug)))
  .map((s) => ({ slug: s.slug, title: s.title, artist: getArtist(s.artistSlug)?.name ?? "" }));
mkdirSync(join(OUT, "qr"), { recursive: true });
const q = (v) => `"${String(v).replace(/"/g, '""')}"`;
const rows = ["slug,title,artist,url"];
for (const w of works) {
  const url = `${BASE}/?scan=${w.slug}`;
  await QRCode.toFile(join(OUT, "qr", `${w.slug}.png`), url, { width: 800, margin: 2, errorCorrectionLevel: "M" });
  rows.push([w.slug, q(w.title), q(w.artist), url].join(","));
}
writeFileSync(join(OUT, "cards.csv"), rows.join("\n") + "\n");
console.log(`${works.length} QR codes in ${join(OUT, "qr")} and ${join(OUT, "cards.csv")}`);
