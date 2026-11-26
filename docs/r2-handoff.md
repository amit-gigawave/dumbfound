# R2 migration: decisions, state and TODOs (handoff for a new session)

Last updated 2026-11-26 (second session: code done, R2 set up and uploaded,
pushed as 8b99d3b; waiting on the Vercel variable). Read this first, then `docs/r2-assets.md` (how the R2
setup works) and `docs/architecture.png` (diagram of the signed-URL design,
now partly superseded, see "Decision" below).

## Goal
Serve the heavy files (GLBs, thumbnails, artwork photos, `/scan` image-target
files) from Cloudflare R2 instead of the Vercel frontend, and keep the
full-quality models off the public site.

## Decision (approved by the founder)
**Option 2: the site shows the lighter models.** The viewers load
`previews/<slug>.glb` (same geometry, 1024 px textures) instead of the
full-quality masters in `sculptures/`. The masters stay private.

**Buyer access: Option 1.** When a buyer needs high quality, we send an
expiring signed link for one model (script run on the studio PC, link valid up
to 7 days, R2's maximum). A buyer page with codes (option 2 below) is a later
upgrade only if requests become frequent. A login (option 3) is not planned.

| Buyer-access option | What | Status |
|---|---|---|
| 1. Expiring link | `node scripts/share-model.mjs <slug> 48h` prints a signed URL | **chosen, to build** |
| 2. Buyer page + code | hidden page, code tied to chosen models + expiry, reuse the signing route | later, if needed |
| 3. Login | accounts via Clerk/Auth.js | not planned |

## Evidence behind the decision
- Previews are about 45% smaller than masters (56 MB vs 101 MB total). Example
  `bajaj-ganesha`: 2.34 MB master, 1.26 MB preview.
- Side by side: indistinguishable at the default view; only fine detail when
  zoomed in is softer (Bajaj's printed Hindi text on the ear flaps becomes a
  blur). Geometry is identical. Comparison images are in
  `docs/compare-*.png` (uncommitted).
- **The `ar/` copies are larger than the masters** (142 MB vs 101 MB; e.g.
  `bajaj-ganesha` 3.28 MB vs 2.34 MB) and keep full-resolution textures. They
  sit in the public bucket and phones fetch them directly, so they would
  undo the protection. See TODO 3.
- Test on 6 AR models (not the whole set): shrinking textures to 2048 px saves
  about 18% in total (only the 4096 px models shrink, by about 45%), 1024 px
  about 37%. The largest file is mostly mesh data and barely shrinks.
  Extrapolation guess for all 52: 15 to 25% at 2048 px, 35 to 40% at 1024 px.
- Honest limit: a browser must download a model to show it, so anyone can
  save what the site shows. Protection here means the *full-quality* files
  never go to the public site, not that the displayed model can't be copied.

## Storage (R2 free tier: 10 GB, 1M writes, 10M reads per month, no egress fees; check Cloudflare pricing)
| Folder | Size | Bucket |
|---|---|---|
| sculptures/ (masters, 53 files) | 101 MB | **private** (about 1% of free tier) |
| previews/ | 56 MB | public |
| ar/ | 142 MB (smaller after TODO 3) | public |
| hero/ | 1.4 MB | public |
| thumbnails/ + artworks/ | about 6 MB | public |
| scan/ | 5.3 MB | public |
| Everything | about 312 MB (about 3%) | |

## What is done (commit cbc8ed7, pushed to origin/main)
- `lib/assets.ts`: `assetUrl` (prefixes `NEXT_PUBLIC_ASSET_BASE`), `ASSET_DIRS`
  now `/hero/ /thumbnails/ /previews/ /ar/ /artworks/ /scan/`, and
  `protectedModelUrl(slug, modelUrl)`.
- `app/api/artworks/[slug]/model/route.ts`: same-origin check, per-IP rate
  limit (in-memory, best effort), 302 to a 5-minute presigned URL for
  `sculptures/<slug>.glb` in the private bucket (uses `aws4fetch`). Without R2
  env vars in dev it redirects to `public/sculptures/`.
- `lib/sculptures.ts`: at the end, `modelUrl` is rewritten through
  `protectedModelUrl` (so today the viewers go through the API).
- `public/hero/`: public copies of the Dancing Shiva models used by
  `HeroScene.tsx` and `components/lab/AboutConcepts.tsx`.
- `app/scan/page.tsx`: target JPGs and `targets.mind.gz` go through `assetUrl`.
- `next.config.ts`: in production with the bucket in use, `/sculptures/` is
  rewritten away (404), because the masters are still committed in git.
- `scripts/r2-sync.mjs`: `/sculptures/*` goes to `R2_PRIVATE_BUCKET`,
  everything else to `R2_BUCKET`. It also uploads `/hero/`, `/artworks/`,
  `/scan/`. `--dry-run` lists 324 files.
- `docs/r2-assets.md` updated. `npm run build` passes (tested with dummy R2 env).

## Done 2026-11-26 (TODOs 2, 4, 5; not committed yet)
- **Viewers load previews.** The loop at the end of `lib/sculptures.ts` sets
  `modelUrl = previewModelUrl(work)` when `NEXT_PUBLIC_ASSET_BASE` is set, so
  every page (ArtworkStage, Spotlight, TrueScale, ViewingRoom, LightingLab,
  LookTweaker, thumb page, /scan, lab/image-ar) gets `/previews/`. Without it
  (local dev, the scripts, which also delete the variable) `modelUrl` stays the
  master. Checked: `next build` with a dummy base; no prerendered page refers
  to `/sculptures/*.glb` or `/api/artworks/`; artwork pages load
  `<base>/previews/<slug>.glb`.
- **`npm run share-model -- <slug> [48h|7d|90m]`** (`scripts/share-model.mjs`)
  prints a signed link for the private master. Signing helper:
  `lib/r2-sign.ts` (`signPrivateGet`, `r2CredentialsFromEnv`), reusable by a
  future buyer page. Tested offline with dummy credentials (the URL signs;
  slug/duration/env errors are reported). Not yet tested against a real bucket.
- **Signed-URL API route deleted** (`app/api/artworks/[slug]/model/route.ts`)
  and `protectedModelUrl` removed. Vercel no longer needs the `R2_*` secrets;
  only `NEXT_PUBLIC_ASSET_BASE`. The `/sculptures/` 404 rewrite stays (masters
  still in git, see 7).

## R2 is set up and uploaded (2026-11-26)
- Cloudflare account `c25d290cfbd25939cd2202c62c3f9378` (Wrangler logged in on
  the studio PC). The account also has `army-ar-assets`: another project, leave it.
- **Public bucket `dft-sculpture-assets`**: CORS GET/HEAD from `*`, exposes
  `Content-Length`. Temporary address
  `https://pub-d2dbe35c493749c5869b7567ef6aaf3a.r2.dev`, **chosen for launch
  for now** (rate-limited and not cached by Cloudflare; fine at current
  traffic). No custom domain yet (see Remaining 2).
- **Private bucket `dft-sculpture-masters`**: no public access; holds the 52
  masters under `sculptures/`.
- `npm run r2-sync` uploaded all 324 files (52 private, 272 public);
  `scripts/r2-manifest.json` written. Checked: public files return 200 with
  the right types and CORS; `sculptures/` returns 404 on the public address.
- R2 API token "R2 Account Token" (Object Read, dft-sculpture-masters only, no
  TTL; rolled once to show the secret); keys only in `.env.local` on the
  studio PC, never on Vercel. No TTL on purpose: the links already expire
  (max 7 days), and an expired token would silently break every link it
  signed. If the PC or `.env.local` leaks, delete/roll the token in the
  dashboard: that cancels every outstanding link. Rotate yearly. `share-model` link tested: 200, byte-identical
  download; the same link with another slug gives 403.

- Code pushed to `origin/main` as `8b99d3b`.
- The site runs at `https://dumbfound.vercel.app` (no custom domain).

## Remaining
1. **Vercel (user):** project `dumbfound` → Settings → Environment Variables →
   `NEXT_PUBLIC_ASSET_BASE=https://pub-d2dbe35c493749c5869b7567ef6aaf3a.r2.dev`
   (no trailing slash), Production + Preview. Delete any old `R2_*` variables.
   Then Deployments → latest → Redeploy (the variable is read at build time).
   Verify: an artwork page's Network tab loads
   `pub-….r2.dev/previews/<slug>.glb`, and
   `https://dumbfound.vercel.app/sculptures/bajaj-ganesha.glb` returns 404.
2. **Custom domain (founder).** `vercel.app` subdomains can't be used: the
   asset domain must be a domain the company owns, with its DNS on THIS
   Cloudflare account (the account has no domains yet; the free plan has no
   CNAME-only setup). Plan: Cloudflare → Add a site → **Connect a domain**
   (not Transfer) → probably `dumbfoundtech.com` (to confirm with the founder)
   → Free plan → check the imported DNS records (agency site, Vercel records
   as DNS-only/grey cloud, MX/TXT for email) → the founder sets the two
   Cloudflare nameservers at the registrar. When Active: R2 →
   `dft-sculpture-assets` → Settings → Custom Domains → `assets.<domain>`
   (Cloudflare creates the DNS record). Then change `NEXT_PUBLIC_ASSET_BASE`
   on Vercel and redeploy; no re-upload. Afterwards disable the r2.dev
   address (`npx wrangler r2 bucket dev-url disable dft-sculpture-assets`).
   If the domain is already on the founder's own Cloudflare account, the
   buckets would have to be recreated there (`npm run r2-sync -- --all`).
3. **AR copy size (founder's call), TODO 3 below.** Until then the public
   `ar/` copies keep full-resolution textures, so phones (and anyone) can
   fetch near-master quality. After the decision: `npm run ar-models`, then
   `npm run r2-sync`.
4. **Housekeeping (TODO 8):** `public/lab/compare-ganesha.html` and the four
   `docs/compare-*.png` are still untracked; keep local, commit or delete.

## Original TODO list (1, 2, 4, 5, 6 now done; 3, 7, 8 open)
1. **Bucket setup (user, Cloudflare dashboard).** Create a public bucket
   (custom domain, CORS `GET/HEAD`, `AllowedOrigins *`, `ExposeHeaders
   ["Content-Length"]`) and a private bucket (no public domain). Create an R2
   S3 API token with read access to the private bucket. `npx wrangler login`.
   Env: `.env.local` gets `R2_BUCKET`, `R2_PRIVATE_BUCKET`, and for
   share-model `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`.
   Vercel gets only `NEXT_PUBLIC_ASSET_BASE` (the R2 secrets are no longer
   needed there). DONE (see "R2 is set up" above).
2. ~~**Switch the viewers to previews (option 2).**~~ DONE, see above. The artwork page
   (`ArtworkStage`), Spotlight, TrueScale, ViewingRoom, LightingLab,
   LookTweaker and ThumbnailStage must load `previewModelUrl(work)` instead of
   the master. Careful: `previewModelUrl` is derived from `work.modelUrl`
   (`lib/sculptures.ts`, near `arModelUrl`), and the loop at the bottom of that
   file rewrites `modelUrl`; the scripts (`add-model`, `make-*`, thumbnails)
   need `modelUrl` to stay the local `/sculptures/<slug>.glb` path, so keep
   that for scripts and only change what the pages get. The thumbnail
   generator renders from the master locally, which is fine.
3. **Decide and shrink the AR copies.** Ask the founder: 2048 px (about 18% smaller on the sample, little visible change,
   suggested) or 1024 px (about 37% smaller, softer in AR). Then change
   `scripts/make-ar-models.mjs` to resize textures to that size (resize with
   sharp before the JPEG encode, like the test: only textures larger than the
   target) and rebuild all with `npm run ar-models`. Test "View in AR" on
   Android (Scene Viewer) and iOS (Quick Look).
4. ~~**Build `scripts/share-model.mjs` (buyer option 1).**~~ DONE, see above. Usage
   `node scripts/share-model.mjs <slug> [duration]` (default 48h, max 7d).
   Reads `.env.local` (`R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`,
   `R2_SECRET_ACCESS_KEY`, `R2_PRIVATE_BUCKET`), signs a GET for
   `sculptures/<slug>.glb` with `aws4fetch` (`signQuery`, `X-Amz-Expires` in
   seconds), optionally adds `response-content-disposition` for a nice file
   name, validates the slug against `lib/sculptures.ts` and prints the URL and
   its expiry time. Add an npm script `share-model` and a short section to
   `docs/r2-assets.md`. Reuse the signing code in the API route (extract to a
   shared helper in `lib/`).
5. ~~**Retire or repurpose the signed-URL API route.**~~ DONE (route deleted, helper kept in `lib/r2-sign.ts`). Under option 2 the site no
   longer needs it. Either delete `app/api/artworks/[slug]/model/route.ts`
   and `protectedModelUrl`, or keep the signing helper only for the script and a
   possible future buyer page. Also remove the `/sculptures/` rewrite only if
   the masters are removed from the deployed files (see 7).
6. **Upload.** `npm run r2-sync -- --dry-run`, then `npm run r2-sync`. Verify
   with the checks in `docs/r2-assets.md` / the plan (curl headers, Network
   tab, `/scan` loading its targets from R2, Android + iOS AR).
7. **Optional, later:** the 162 GLBs are still in git (451 MB repo). Untrack
   `public/sculptures/` (and decide about `ar/`, `previews/`) so they are not
   deployed to Vercel; purging history needs a force-push and is a separate
   decision. Better rate limiting (Upstash/Vercel KV) only matters if the API
   route stays.
8. **Housekeeping:** decide what to do with `public/lab/compare-ganesha.html`
   (an interactive side-by-side viewer for Ganesha; written but never tested,
   and it would be deployed with the site, and `/sculptures/` is hidden in
   production so it would break there) and the four `docs/compare-*.png`
   images (1 to 4 MB each). Commit them, keep them local, or delete.

## Not planned / out of scope
- `/scan8` (8th Wall): its `works.json` still has relative `/ar/<slug>.glb`
  paths. Leave unless the founder wants it on R2.
- Draco decoder (`/draco/`), `/vendor/` (MindAR, model-viewer), `public/lab`:
  stay on the site (MindAR is loaded as an ES module with relative imports;
  Draco starts a Worker from a blob; both add CORS risk for no storage gain).

## Environment notes
- No git identity is configured on this machine. The last commit used
  `git -c user.name="Ayan Ali" -c user.email="73979701+ayanalimevv@users.noreply.github.com"`
  (taken from earlier commits). No config was changed.
- Puppeteer's bundled Chrome is not downloaded. For scripts that need a
  browser, pass `executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe"`.
- The project was cloned to `D:\Ayan\dft-sculpture`; the dev server may still be
  running on port 3000 (`npx next dev -H 0.0.0.0 -p 3000`, LAN link
  `http://192.168.0.57:3000`).
- Earlier plan file (outside the repo, may be gone):
  `C:\Users\user\.claude\plans\so-we-need-to-snuggly-pretzel.md`.
