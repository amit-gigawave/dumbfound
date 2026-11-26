// Uploads what the live site and buyers need to Cloudflare R2 and writes
// lib/model-map.ts. Only new or changed files are sent; what's been sent is
// recorded in scripts/r2-manifest.json (commit it, and lib/model-map.ts, with
// the change).
//
//   npm run r2-sync                 upload what's new or changed
//   npm run r2-sync -- --dry-run    list it, upload nothing, write nothing
//   npm run r2-sync -- --all        upload everything again
//   npm run r2-sync -- --prune      also delete bucket files no longer needed
//                                   (run AFTER the new site is deployed: the
//                                   old deployment may still use them)
//
// What goes where:
//   private bucket (R2_PRIVATE_BUCKET)  /sculptures/<slug>.glb  full-quality masters
//   public bucket  (R2_BUCKET)          /m/<hash>.bin   previews + hero models, scrambled
//                                       /m/<hash>.glb   AR copies (plain: phones read them)
//                                       /thumbnails/, /artworks/, /scan/  images
// <hash> is the first 32 hex of the uploaded file's SHA-256, so names can't be
// guessed and a changed model gets a new name. The site serves /m/ from its own
// domain (next.config.ts). Scrambling: lib/model-codec.ts.
//
// Needs R2_BUCKET and R2_PRIVATE_BUCKET (in .env.local) and a Cloudflare login:
// `npx wrangler login` once, or CLOUDFLARE_API_TOKEN. Run it BEFORE pushing a
// change that refers to new files. Full notes: docs/r2-assets.md.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadWorks } from "./lib/catalogue.mjs";
import { scramble } from "../lib/model-codec.ts";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const all = args.includes("--all");
const prune = args.includes("--prune");

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
// Works must be read with their local paths (/sculptures/… etc.).
delete process.env.NEXT_PUBLIC_ASSET_BASE;
delete process.env.MODELS_FROM_R2;
const bucket = process.env.R2_BUCKET;
const privateBucket = process.env.R2_PRIVATE_BUCKET;
if ((!bucket || !privateBucket) && !dryRun) {
  console.error("Set R2_BUCKET (public) and R2_PRIVATE_BUCKET (masters) in .env.local first.");
  process.exit(1);
}
const bucketFor = (key) => (key.startsWith("/sculptures/") ? privateBucket : bucket);

const MANIFEST = "scripts/r2-manifest.json";
const MODEL_MAP = "lib/model-map.ts";
const manifest = existsSync(MANIFEST) ? JSON.parse(readFileSync(MANIFEST, "utf8")) : {};

// Images and masters: a day, then revalidate in the background (same as
// next.config.ts). Hashed model files never change: cache for a year, and
// let Vercel's CDN (which fetches them for /m/) keep them too.
const CACHE = "public, max-age=86400, stale-while-revalidate=2592000";
const CACHE_IMMUTABLE = "public, max-age=31536000, s-maxage=31536000, immutable";
const TYPES = {
  ".glb": "model/gltf-binary",
  ".bin": "application/octet-stream",
  ".usdz": "model/vnd.usdz+zip",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gz": "application/gzip",
};
const sha256 = (buf) => createHash("sha256").update(buf).digest();

const works = await loadWorks();
/** Every file to keep in a bucket: key → { file, hash, cache }. */
const wanted = new Map();
const missing = [];

// 1. Files uploaded as they are, under their site path.
const addPlain = (url) => {
  if (!url) return;
  const key = url.split("?")[0];
  const file = join("public", key);
  if (!existsSync(file)) return missing.push(key);
  wanted.set(key, { file, hash: sha256(readFileSync(file)).toString("hex"), cache: CACHE });
};
for (const w of works) {
  addPlain(w.thumbnail);
  addPlain(w.modelUrl); // master → private bucket
  addPlain(w.usdzUrl);
}
for (const f of readdirSync("public/thumbnails")) addPlain(`/thumbnails/${f}`);
for (const f of readdirSync("public/artworks", { withFileTypes: true }))
  if (f.isFile()) addPlain(`/artworks/${f.name}`);
for (const f of readdirSync("public/scan", { recursive: true, withFileTypes: true }))
  if (f.isFile())
    addPlain(`/${join(f.parentPath, f.name).replaceAll("\\", "/").replace(/^public\//, "")}`);

// 2. Models the site shows: hashed names; previews and hero models scrambled.
const outDir = join(tmpdir(), "dft-r2-models");
mkdirSync(outDir, { recursive: true });
const modelMap = {};
const addModel = (path, scrambled) => {
  const file = join("public", path);
  if (!existsSync(file)) return missing.push(path);
  const plain = readFileSync(file);
  const bytes = scrambled ? scramble(plain, sha256(plain).subarray(0, 11)) : plain;
  const hash = sha256(bytes).toString("hex");
  const key = `/m/${hash.slice(0, 32)}${scrambled ? ".bin" : ".glb"}`;
  const out = join(outDir, key.slice(3));
  if (!existsSync(out)) writeFileSync(out, bytes);
  modelMap[path] = key;
  wanted.set(key, { file: out, hash, cache: CACHE_IMMUTABLE });
};
for (const w of works) {
  if (!w.modelUrl) continue;
  addModel(`/previews/${w.slug}.glb`, true);
  addModel(`/ar/${w.slug}.glb`, false);
}
for (const f of readdirSync("public/hero")) if (f.endsWith(".glb")) addModel(`/hero/${f}`, true);

if (missing.length) console.warn(`Not in public/ (not uploaded):\n  ${missing.join("\n  ")}`);

const todo = [...wanted]
  .filter(([key, v]) => all || manifest[key] !== v.hash)
  .map(([key, v]) => ({ key, ...v }))
  .sort((a, b) => a.key.localeCompare(b.key));
const stale = prune ? Object.keys(manifest).filter((key) => !wanted.has(key)).sort() : [];

console.log(
  `${wanted.size} files (${Object.keys(modelMap).length} models under /m/), ${todo.length} to upload` +
    (prune ? `, ${stale.length} to delete` : "") +
    (dryRun ? " (dry run)" : "") +
    ".",
);
if (dryRun) {
  for (const t of todo) console.log(`  + ${t.key}`);
  for (const key of stale) console.log(`  - ${key}`);
  process.exit(0);
}

const wrangler = (cmd) =>
  new Promise((resolve, reject) => {
    const child = spawn("npx", ["--yes", "wrangler@4", ...cmd], {
      shell: true,
      stdio: ["ignore", "ignore", "pipe"],
    });
    let err = "";
    child.stderr.on("data", (d) => (err += d));
    child.on("close", (code) =>
      code === 0 ? resolve() : reject(new Error(`wrangler exited ${code}\n${err}`)),
    );
  });

const put = ({ key, file, cache }) =>
  wrangler([
    "r2", "object", "put", `${bucketFor(key)}${key}`, "--file", `"${file}"`, "--remote",
    "--content-type",
    TYPES[key.slice(key.lastIndexOf(".")).toLowerCase()] ?? "application/octet-stream",
    "--cache-control", `"${cache}"`,
  ]);
const del = (key) => wrangler(["r2", "object", "delete", `${bucketFor(key)}${key}`, "--remote"]);

const saveManifest = () =>
  writeFileSync(MANIFEST, JSON.stringify(manifest, Object.keys(manifest).sort(), 2) + "\n");

// A few at a time; the manifest is saved after each file so a failed run resumes.
let failed = 0;
const run = async (items, label, action) => {
  let done = 0;
  const queue = [...items];
  const worker = async () => {
    for (let item; (item = queue.shift()); ) {
      const name = item.key ?? item;
      try {
        await action(item);
        console.log(`  ${label} [${++done}/${items.length}] ${name}`);
      } catch (e) {
        failed++;
        console.error(`${name}: ${e.message ?? e}`);
      }
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
};

await run(todo, "up", async (t) => {
  await put(t);
  manifest[t.key] = t.hash;
  saveManifest();
});

// The site's address book for models; written only when every model is up.
const modelsUp = Object.values(modelMap).every((key) => manifest[key] === wanted.get(key).hash);
if (modelsUp) {
  const body = Object.keys(modelMap)
    .sort()
    .map((path) => `  ${JSON.stringify(path)}: ${JSON.stringify(modelMap[path])},`)
    .join("\n");
  writeFileSync(
    MODEL_MAP,
    "// Generated by scripts/r2-sync.mjs: do not edit. Commit it with the upload.\n" +
      "// Site path of each model the site shows → its hashed, same-domain address\n" +
      "// (/m/<content hash>.bin = scrambled preview/hero, .glb = plain AR copy).\n" +
      `export const MODEL_MAP: Record<string, string> = {\n${body}\n};\n`,
  );
  console.log(`Wrote ${MODEL_MAP} (${Object.keys(modelMap).length} models).`);
} else {
  console.error(`Not every model is uploaded, so ${MODEL_MAP} was left as it was.`);
}

await run(stale, "del", async (key) => {
  await del(key);
  delete manifest[key];
  saveManifest();
});

console.log(failed ? `${failed} failed; run it again to retry them.` : "Done.");
process.exit(failed ? 1 : 0);
