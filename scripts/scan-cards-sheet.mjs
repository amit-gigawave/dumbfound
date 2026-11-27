// Every scannable work on one page: its picture target (what the 8th Wall app
// looks for, taken from the app's own image-targets/) and a QR code to its
// scan link, laid out as print cards, two to an A4 sheet. Writes one
// self-contained HTML file (pictures and QR codes embedded) and a PDF of it.
//
//   node scripts/scan-cards-sheet.mjs --targets "<8th Wall project>/image-targets" --out "<folder>"
//        [--base https://sculpted-india-ar.vercel.app]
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
const BASE = arg("--base", "https://sculpted-india-ar.vercel.app").replace(/\/$/, "");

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
  const json = join(TARGETS, `${w.slug}.json`);
  if (!existsSync(json)) {
    missing.push(w);
    continue;
  }
  const t = JSON.parse(readFileSync(json, "utf8"));
  // The picture as uploaded (the target is a crop of it): what gets printed.
  const picture = readFileSync(join(TARGETS, t.resources.originalImage));
  const url = `${BASE}/?scan=${w.slug}`;
  const qr = await QRCode.toString(url, { type: "svg", margin: 0, errorCorrectionLevel: "M", color: { dark: "#1c1a17", light: "#0000" } });
  cards.push({ w, artist: getArtist(w.artistSlug)?.name ?? "", picture: picture.toString("base64"), qr, url });
}

const card = ({ w, artist, picture, qr, url }, i) => `
  <article class="card">
    <figure class="target"><img src="data:image/jpeg;base64,${picture}" alt="${esc(w.title)}"></figure>
    <div class="info">
      <p class="num">${String(i + 1).padStart(2, "0")}</p>
      <p class="artist">${esc(artist)}</p>
      <h2>${esc(w.title)}</h2>
      <p class="meta">${esc([w.year, w.material].filter(Boolean).join(" · "))}</p>
      <p class="meta">${esc(w.dimensions ?? "")}</p>
      <div class="qr">${qr}</div>
      <ol class="steps">
        <li>Scan the code with your phone</li>
        <li>Point the camera at the picture</li>
      </ol>
      <p class="link">${esc(url.replace(/^https:\/\//, ""))}</p>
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
  main { max-width: 1060px; margin: 0 auto; padding: 16px; display: grid; gap: 16px; }
  .card { background: var(--paper); display: grid; grid-template-columns: 100mm 1fr; gap: 10mm;
          padding: 8mm 10mm; border: 1px solid var(--rule); border-radius: 10px; width: 210mm; height: 148.5mm; margin: 0 auto; }
  .target { margin: 0; width: 100mm; height: 132.5mm; display: grid; place-items: center; background: #fff; }
  .target img { max-width: 100%; max-height: 100%; display: block; }
  .info { display: flex; flex-direction: column; min-width: 0; padding-top: 2mm; }
  .num { margin: 0; font-size: 10px; letter-spacing: .22em; color: var(--stone); }
  .artist { margin: 4mm 0 0; color: var(--accent); font-size: 13px; }
  h2 { margin: 1mm 0 2mm; font: 400 25px/1.1 Marcellus, Georgia, serif; }
  .meta { margin: 0; font-size: 11.5px; color: var(--stone); }
  .qr { width: 42mm; height: 42mm; margin-top: auto; }
  .qr svg { width: 100%; height: 100%; display: block; }
  .steps { margin: 3mm 0 0; padding-left: 4.5mm; font-size: 11.5px; }
  .link { margin: 2mm 0 0; font-size: 9.5px; color: var(--stone); word-break: break-all; }
  .missing { max-width: 1060px; margin: 0 auto; padding: 8px 16px 40px; color: var(--stone); }
  @media screen and (max-width: 860px) {
    .card { width: 100%; height: auto; grid-template-columns: 1fr; padding: 16px; }
    .target { width: 100%; height: auto; aspect-ratio: 3 / 4; }
    .qr { width: 160px; height: 160px; margin-top: 16px; }
  }
  @page { size: A4 portrait; margin: 0; }
  @media print {
    body { background: #fff; }
    header, .missing { display: none; }
    main { padding: 0; gap: 0; max-width: none; }
    .card { border: 0; border-radius: 0; border-bottom: 1px dashed var(--rule); break-inside: avoid; }
    .card:nth-child(2n) { border-bottom: 0; break-after: page; }
  }
</style>
</head>
<body>
<header>
  <h1>Scan cards</h1>
  <p>${cards.length} works. Each card has the work's picture target and a QR code to its own scan link. Print at 100% on A4, two cards to a sheet, and cut along the dashed line.</p>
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
