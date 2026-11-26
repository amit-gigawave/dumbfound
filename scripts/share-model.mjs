// Prints an expiring download link for one work's FULL-QUALITY model (the
// master in the private R2 bucket), to send to a buyer. The site itself only
// shows the lighter /previews/ copies (docs/r2-handoff.md).
//
//   npm run share-model -- <slug>            link valid 48 hours
//   npm run share-model -- <slug> 7d         up to 7 days (R2's limit)
//   npm run share-model -- <slug> 90m        units: m (minutes), h, d
//
// Needs in .env.local: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY
// (an R2 API token with read access to the private bucket) and
// R2_PRIVATE_BUCKET. The link can't be revoked before it expires except by
// rotating that token, so keep durations short. Notes: docs/r2-assets.md.
import { existsSync } from "node:fs";
import { loadWorks } from "./lib/catalogue.mjs";
import { MAX_EXPIRES_SECONDS, r2CredentialsFromEnv, signPrivateGet } from "../lib/r2-sign.ts";

const [slug, duration = "48h"] = process.argv.slice(2);
const fail = (msg) => {
  console.error(msg);
  process.exit(1);
};

if (!slug || slug.startsWith("-")) {
  fail("Usage: npm run share-model -- <slug> [duration, e.g. 48h, 7d, 90m; default 48h]");
}

const m = /^(\d+)\s*([mhd])$/i.exec(duration);
if (!m) fail(`Can't read the duration "${duration}". Use e.g. 90m, 48h or 7d.`);
const seconds = Number(m[1]) * { m: 60, h: 3600, d: 86400 }[m[2].toLowerCase()];
if (seconds < 60 || seconds > MAX_EXPIRES_SECONDS) {
  fail(`The duration must be between 1 minute and 7 days (R2's limit); got ${duration}.`);
}

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
// Read the catalogue with its local paths (/sculptures/<slug>.glb).
delete process.env.NEXT_PUBLIC_ASSET_BASE;
const works = await loadWorks();
const work = works.find((w) => w.slug === slug);
if (!work) {
  const close = works.filter((w) => w.slug.includes(slug) || slug.includes(w.slug)).map((w) => w.slug);
  fail(`No work "${slug}" in lib/sculptures.ts.${close.length ? ` Did you mean: ${close.join(", ")}?` : ""}`);
}
if (!work.modelUrl) fail(`"${slug}" has no 3D model.`);

const creds = r2CredentialsFromEnv();
if ("missing" in creds) fail(`Set ${creds.missing.join(", ")} in .env.local first (docs/r2-assets.md).`);

const key = work.modelUrl.split("?")[0].replace(/^\//, ""); // sculptures/<slug>.glb
const url = await signPrivateGet(creds, key, seconds, `${slug}.glb`);
const expires = new Date(Date.now() + seconds * 1000);

console.log(`\n${work.title} — full-quality model (${key})`);
console.log(`Link valid until ${expires.toLocaleString()} (${duration}):\n`);
console.log(url + "\n");
