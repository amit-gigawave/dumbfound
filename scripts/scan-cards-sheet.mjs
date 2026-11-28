// Every scannable work on one page: its picture target (what the 8th Wall app
// looks for, taken from the app's own image-targets/) and a QR code to its
// scan link, laid out as print cards, ONE to an A4 page (2026-11-28: the bigger
// the printed picture, the further away it can be read, and A3 isn't available).
// Writes one self-contained HTML file (pictures and QR codes embedded) and a PDF.
//
//   node scripts/scan-cards-sheet.mjs --targets "<8th Wall project>/image-targets" --out "<folder>"
//        [--base https://sculpted-india-ar.vercel.app] [--edge]
//   --edge: the cards with the detailed frame (targets named <slug>-edge, from
//   `studio-targets.mjs --edge`); their links add &edge=1.
//
// A work is included when the project has a target named with its slug
// (docs/scan-8thwall.md). Works without one are listed at the end.
import QRCode from "qrcode";
import puppeteer from "puppeteer";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const arg = (n, d) => {
  const i = process.argv.indexOf(n);
  return i > -1 ? process.argv[i + 1] : d;
};
const TARGETS = arg("--targets");
const OUT = arg("--out");
if (!TARGETS || !OUT) throw new Error('usage: --targets "<project>/image-targets" --out "<folder>" [--base <url>]');
const EDGE = process.argv.includes("--edge");
const BASE = arg("--base", "https://sculpted-india-ar.vercel.app").replace(/\/$/, "");

// The printed picture is PICTURE_W x PICTURE_H mm (3:4, like every target). The app works real size
// out from the picture's height, so each link carries it: &card=<mm> (default in the app: 132.5).
const PICTURE_W = 180;
const PICTURE_H = 240;

const { sculptures } = await import(pathToFileURL(resolve("lib/sculptures.ts")).href);
const { getArtist } = await import(pathToFileURL(resolve("lib/artists.ts")).href);
// Catalogue order (as lib/catalogue-order.ts): Thota Vaikuntam first, then the
// other artists A–Z, works with known details first within an artist.
const catalogueOrder = (works) => {
  const lead = (w) => (w.artistSlug === "thota-vaikuntam" ? 0 : 1);
  const name = (w) => getArtist(w.artistSlug)?.name ?? "￿";
  const details = (w) => Boolean(w.material || w.dimensions);
  return [...works].sort(
    (a, b) => lead(a) - lead(b) || name(a).localeCompare(name(b)) || Number(details(b)) - Number(details(a)),
  );
};

const esc = (s) =>
  String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

const cards = [];
const missing = [];
for (const w of catalogueOrder(sculptures.filter((s) => s.modelUrl))) {
  const json = join(TARGETS, `${w.slug}${EDGE ? "-edge" : ""}.json`);
  if (!existsSync(json)) {
    missing.push(w);
    continue;
  }
  const t = JSON.parse(readFileSync(json, "utf8"));
  // What gets printed is the picture the app tracks. Every target is its whole 768 x 1024 image,
  // except the first one (Ganesha), which is a crop of a square upload: print the crop for that one.
  const p = t.properties;
  const whole = p.left === 0 && p.top === 0 && p.width === p.originalWidth && p.height === p.originalHeight;
  const picture = readFileSync(join(TARGETS, whole ? t.resources.originalImage : t.resources.croppedImage));
  if (!whole) console.log(`${w.slug}: printing the cropped picture (the target is a crop of its upload)`);
  const url = `${BASE}/?scan=${w.slug}${EDGE ? "&edge=1" : ""}&card=${PICTURE_H}`;
  const qr = await QRCode.toString(url, { type: "svg", margin: 0, errorCorrectionLevel: "M", color: { dark: "#1c1a17", light: "#0000" } });
  cards.push({ w, artist: getArtist(w.artistSlug)?.name ?? "", picture: picture.toString("base64"), qr, url });
}

const card = ({ w, artist, picture, qr, url }) => `
  <article class="card">
    <figure class="target"><img src="data:image/jpeg;base64,${picture}" alt="${esc(w.title)}"></figure>
    <div class="info">
      <div class="text">
        <p class="artist">${esc(artist)}</p>
        <h2>${esc(w.title)}</h2>
        <p class="meta">${esc([w.year, w.material, w.dimensions].filter(Boolean).join(" · "))}</p>
        <p class="steps">Scan the code, then point the camera at the picture.</p>
        <p class="link">${esc(url.replace(/^https:\/\//, ""))}</p>
      </div>
      <div class="qr">${qr}</div>
    </div>
  </article>`;

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Scan cards</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Marcellus&family=Inter:wght@400;500&display=swap" rel="stylesheet">
<style>
  :root { --ink:#1c1a17; --stone:#6f6a62; --rule:#dcd8cf; --paper:#ffffff; --accent:#2f5d46; --bg:#efede8; }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--ink); font: 14px/1.45 Inter, system-ui, sans-serif; }
  header { max-width: 1060px; margin: 0 auto; padding: 32px 16px 8px; }
  header h1 { font: 400 34px/1.1 Marcellus, Georgia, serif; margin: 0 0 6px; }
  header p { margin: 0; color: var(--stone); max-width: 62ch; }
  main { max-width: 1060px; margin: 0 auto; padding: 16px; display: grid; gap: 16px; justify-items: center; }
  /* One card is one A4 page: the picture (${PICTURE_W} x ${PICTURE_H} mm) as large as it goes, then a strip with the
     work's details and its QR code. */
  .card { background: var(--paper); width: 210mm; height: 297mm; margin: 0 auto; padding: 8mm 15mm 8mm;
          border: 1px solid var(--rule); display: flex; flex-direction: column; gap: 5mm; }
  .target { margin: 0; width: ${PICTURE_W}mm; height: ${PICTURE_H}mm; flex: none; }
  .target img { width: 100%; height: 100%; display: block; }
  .info { flex: 1; min-height: 0; display: flex; align-items: center; justify-content: space-between; gap: 8mm; }
  .text { min-width: 0; }
  .artist { margin: 0; color: var(--accent); font-size: 12.5px; }
  h2 { margin: 1mm 0 1.5mm; font: 400 24px/1.1 Marcellus, Georgia, serif; }
  .meta { margin: 0; font-size: 11px; color: var(--stone); }
  .steps { margin: 3mm 0 0; font-size: 11px; }
  .link { margin: 1.5mm 0 0; font-size: 8.5px; color: var(--stone); word-break: break-all; }
  .qr { width: 32mm; height: 32mm; flex: none; }
  .qr svg { width: 100%; height: 100%; display: block; }
  .missing { max-width: 1060px; margin: 0 auto; padding: 8px 16px 40px; color: var(--stone); }
  @page { size: A4 portrait; margin: 0; }
  @media print {
    body { background: #fff; }
    header, .missing { display: none; }
    main { padding: 0; gap: 0; max-width: none; }
    .card { border: 0; break-after: page; break-inside: avoid; }
    .card:last-child { break-after: auto; }
  }
</style>
</head>
<body>
<header>
  <h1>Scan cards</h1>
  <p>${cards.length} works. Each card has the work's picture target and a QR code to its own scan link. One card to an A4 page: print at 100% ("actual size", not "fit to page"), on matt paper, and keep the picture flat. Its link carries the printed picture's height (${PICTURE_H} mm), so the work comes out at real size.</p>
</header>
<main>${cards.map(card).join("")}
</main>
${missing.length ? `<p class="missing">No picture target yet (add one in the 8th Wall editor, named with the slug): ${missing.map((w) => esc(w.slug)).join(", ")}</p>` : ""}
</body>
</html>
`;

mkdirSync(OUT, { recursive: true });
const htmlPath = resolve(OUT, "scan-cards.html");
writeFileSync(htmlPath, html);

const browser = await puppeteer.launch();
const page = await browser.newPage();
await page.goto(pathToFileURL(htmlPath).href, { waitUntil: "networkidle0", timeout: 120000 });
await page.pdf({ path: resolve(OUT, "scan-cards.pdf"), format: "A4", printBackground: true, preferCSSPageSize: true });
await browser.close();

console.log(`${cards.length} cards: ${htmlPath} and scan-cards.pdf`);
if (missing.length) console.log(`no target yet: ${missing.map((w) => w.slug).join(", ")}`);
