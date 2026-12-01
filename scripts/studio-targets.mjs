// Pictures for the 8th Wall scan app (Documents/8th Wall/Sculpted_India,
// docs/scan-8thwall.md), into an output folder:
//   <out>/print/<slug>.jpg               the picture to print (work on white, 768x1024);
//                                        also the picture to upload in the 8th Wall editor
//   <out>/image-targets/<slug>.json      a ready-made target (same format the editor makes)
//   <out>/image-targets/<slug>_*.jpg     original / cropped / luminance / thumbnail
//
// Targets are normally added in the 8th Wall editor, named with the slug. The
// ready-made files can instead be copied into the project's image-targets/.
// The app gets everything else (title, artist, the model on R2) from the
// website, so no models or works list are written here.
//
// A Studio image target is: a 3:4 portrait crop of the picture, turned into a
// 480x640 grayscale "luminance" image, plus a small JSON (crop rectangle etc.).
// Verified against a target Studio made itself: plain grayscale matches to ~1/255.
//
//   node scripts/studio-targets.mjs --out "<folder>" [--edge] [<slug> ...]   (default: every 3D work)
//
// --edge: the same pictures with a wide, detailed frame around the work, written as targets named
// "<slug>-edge" (files <slug>-edge*). The plain pictures are about two thirds blank white, so the
// camera's fix on the card's place and angle rests on the sculpture alone, in the middle. The frame is
// a seeded, non-repeating field of ink, green, sage and sand shards (a terrazzo, like stone chips):
// corners at every scale out to the edges, different on every work. Open it with `&edge=1` on the scan link.
import sharp from "sharp";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";

const oi = process.argv.indexOf("--out");
if (oi < 0 || !process.argv[oi + 1]) throw new Error('usage: --out "<folder>"');
const OUT = resolve(process.argv[oi + 1]);
const EDGE = process.argv.includes("--edge");

const { sculptures } = await import(pathToFileURL(resolve("lib/sculptures.ts")).href);
const only = process.argv.slice(2).filter((a, i, all) => !a.startsWith("--") && all[i - 1] !== "--out");

// ---- the frame (--edge) ----
const FRAME = 96; // px of the 768 x 1024 picture: 22.5 mm on the 180 mm wide print
const INK = "#15130f";
const PALETTE = [
  [INK, 0.1],
  ["#1e3326", 0.3],
  ["#396046", 0.22],
  ["#95c6a5", 0.2],
  ["#cdbf9f", 0.18],
];
const seeded = (text) => {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
const frameSvg = (seed) => {
  const rnd = seeded(seed);
  const pick = () => {
    let r = rnd();
    for (const [col, w] of PALETTE) if ((r -= w) < 0) return col;
    return PALETTE[0][0];
  };
  const shards = [];
  for (let i = 0; i < 900; i++) {
    const cx = rnd() * W, cy = rnd() * H;
    if (cx > FRAME + 30 && cx < W - FRAME - 30 && cy > FRAME + 30 && cy < H - FRAME - 30) continue; // inside the panel
    const r = 4 + Math.pow(rnd(), 2.6) * 40; // many small, a few large: corners at every scale
    const n = 3 + Math.floor(rnd() * 4);
    const a0 = rnd() * Math.PI * 2;
    const pts = [];
    for (let k = 0; k < n; k++) {
      const a = a0 + (k / n) * Math.PI * 2 + (rnd() - 0.5) * 0.9;
      const rr = r * (0.55 + rnd() * 0.6);
      pts.push(`${(cx + Math.cos(a) * rr).toFixed(1)},${(cy + Math.sin(a) * rr).toFixed(1)}`);
    }
    shards.push(`<polygon points="${pts.join(" ")}" fill="${pick()}"/>`);
  }
  const iw = W - 2 * FRAME, ih = H - 2 * FRAME;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs><clipPath id="band" clip-rule="evenodd"><path clip-rule="evenodd" d="M0 0H${W}V${H}H0Z M${FRAME} ${FRAME}V${H - FRAME}H${W - FRAME}V${FRAME}Z"/></clipPath></defs>
  <rect width="${W}" height="${H}" fill="#f1ece1"/>
  <g clip-path="url(#band)">${shards.join("")}</g>
  <rect x="${FRAME - 3}" y="${FRAME - 3}" width="${iw + 6}" height="${ih + 6}" fill="none" stroke="${INK}" stroke-width="6"/>
</svg>`;
};

for (const d of ["image-targets", "print"]) mkdirSync(join(OUT, d), { recursive: true });

// The printed picture is a 3:4 portrait canvas (the engine’s planar target shape), so the
// whole picture is tracked and nothing is cropped away, wide works included.
const W = 768;
const H = 1024;
const PAD = 24;
const BW = W - 2 * PAD;
const BH = H - 2 * PAD;
const WHITE = { r: 255, g: 255, b: 255, alpha: 1 };

const works = [];
for (const s of sculptures) {
  const work = s.slug;
  const slug = EDGE ? `${work}-edge` : work; // the target's name and file names
  if (!s.modelUrl || (only.length && !only.includes(work))) continue;
  if (!s.thumbnail) throw new Error(`"${slug}" has no thumbnail`);

  // 1) The work on white, trimmed to its outline, centred in a 1024 square.
  //    (Pad with OPAQUE white: transparent padding flattens to black bars.)
  const flat = await sharp(resolve("public" + s.thumbnail.split("?")[0]))
    .flatten({ background: "#ffffff" })
    .toBuffer();
  const trimmed = await sharp(flat).trim({ threshold: 1 }).toBuffer({ resolveWithObject: true });
  const original = EDGE
    ? await sharp(Buffer.from(frameSvg(work)))
        .composite([
          {
            input: await sharp(trimmed.data)
              .resize(W - 2 * FRAME - 40, H - 2 * FRAME - 40, { fit: "contain", background: WHITE })
              .extend({ top: 20, bottom: 20, left: 20, right: 20, background: WHITE })
              .flatten({ background: "#ffffff" })
              .toBuffer(),
            left: FRAME,
            top: FRAME,
          },
        ])
        .flatten({ background: "#ffffff" })
        .jpeg({ quality: 92 })
        .toBuffer()
    : await sharp(trimmed.data)
        .resize(BW, BH, { fit: "contain", background: WHITE })
        .extend({ top: PAD, bottom: PAD, left: PAD, right: PAD, background: WHITE })
        .flatten({ background: "#ffffff" })
        .jpeg({ quality: 92 })
        .toBuffer();
  // 2) The crop is the whole picture (already 3:4).
  const left = 0;
  const top = 0;
  const cw = W;
  const ch = H;

  const cropped = sharp(original).extract({ left, top, width: cw, height: ch });
  await cropped.clone().jpeg({ quality: 92 }).toFile(join(OUT, "image-targets", `${slug}_cropped.jpg`));
  await cropped
    .clone()
    .resize(480, 640, { fit: "fill" })
    .grayscale()
    .toColourspace("srgb")
    .jpeg({ quality: 92 })
    .toFile(join(OUT, "image-targets", `${slug}_luminance.jpg`));
  await cropped
    .clone()
    .resize(263, 350, { fit: "fill" })
    .jpeg({ quality: 85 })
    .toFile(join(OUT, "image-targets", `${slug}_thumbnail.jpg`));
  writeFileSync(join(OUT, "image-targets", `${slug}_original.jpg`), original);
  writeFileSync(join(OUT, "print", `${slug}.jpg`), original);

  const now = Date.now();
  writeFileSync(
    join(OUT, "image-targets", `${slug}.json`),
    JSON.stringify(
      {
        type: "PLANAR",
        properties: { top, left, width: cw, height: ch, isRotated: false, originalWidth: W, originalHeight: H },
        imagePath: `image-targets/${slug}_luminance.jpg`,
        metadata: null,
        name: slug,
        resources: {
          originalImage: `${slug}_original.jpg`,
          croppedImage: `${slug}_cropped.jpg`,
          thumbnailImage: `${slug}_thumbnail.jpg`,
          luminanceImage: `${slug}_luminance.jpg`,
        },
        created: now,
        updated: now,
      },
      null,
      2,
    ) + "\n",
  );

  works.push(slug);
}
const missing = only.filter((sl) => !works.includes(EDGE ? `${sl}-edge` : sl));
if (missing.length) console.warn(`no 3D work named: ${missing.join(", ")}`);
console.log(`${works.length} pictures written to ${OUT}`);
