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
//   node scripts/studio-targets.mjs --out "<folder>" [<slug> ...]   (default: every 3D work)
import sharp from "sharp";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";

const oi = process.argv.indexOf("--out");
if (oi < 0 || !process.argv[oi + 1]) throw new Error('usage: --out "<folder>"');
const OUT = resolve(process.argv[oi + 1]);

const { sculptures } = await import(pathToFileURL(resolve("lib/sculptures.ts")).href);
const only = process.argv.slice(2).filter((a, i, all) => !a.startsWith("--") && all[i - 1] !== "--out");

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
  const slug = s.slug;
  if (!s.modelUrl || (only.length && !only.includes(slug))) continue;
  if (!s.thumbnail) throw new Error(`"${slug}" has no thumbnail`);

  // 1) The work on white, trimmed to its outline, centred in a 1024 square.
  //    (Pad with OPAQUE white: transparent padding flattens to black bars.)
  const flat = await sharp(resolve("public" + s.thumbnail.split("?")[0]))
    .flatten({ background: "#ffffff" })
    .toBuffer();
  const trimmed = await sharp(flat).trim({ threshold: 1 }).toBuffer({ resolveWithObject: true });
  const original = await sharp(trimmed.data)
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
const missing = only.filter((sl) => !works.includes(sl));
if (missing.length) console.warn(`no 3D work named: ${missing.join(", ")}`);
console.log(`${works.length} pictures written to ${OUT}`);
