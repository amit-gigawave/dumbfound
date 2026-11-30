# Models on Cloudflare R2 (hashed, scrambled, same domain)

> **Decisions, history and the TODO list are in [`r2-handoff.md`](r2-handoff.md).**

## In one paragraph

The site never shows a full-quality model. Visitors get the light **preview**
(same geometry, 1024 px textures), **scrambled** so it isn't a valid 3D file
until our viewer unscrambles it in memory, under a **hashed name** on the
site's **own domain**: `dumbfound.vercel.app/m/<hash>.bin`. Vercel fetches
`/m/` from the R2 bucket behind the scenes, so the bucket's address never
appears in a page. "View in AR" gets a plain 1024 px AR copy (`/m/<hash>.glb`),
because the phone's AR app reads that file itself. The **full-quality masters**
sit in a private bucket and only leave it as expiring buyer links
(`npm run share-model`). This copies the useful parts of Sketchfab's approach.

**Honest limit:** a browser must download a model to show it. Scrambling stops
"save as" and casual copying, not a developer who reads our JavaScript (the
same is true of Sketchfab). The AR copies are plain by necessity; their
1024 px textures are the protection there.

## Current setup (2026-11-26)

| | |
|---|---|
| Cloudflare account | `c25d290cfbd25939cd2202c62c3f9378` |
| Public bucket | `dft-sculpture-assets`, origin `https://pub-d2dbe35c493749c5869b7567ef6aaf3a.r2.dev` (only Vercel uses it) |
| Private bucket | `dft-sculpture-masters` (no public address) |
| Vercel env | **`R2_PUBLIC_ORIGIN`** = the public bucket's origin above. Nothing else. **Not** `NEXT_PUBLIC_ASSET_BASE` (that would put the bucket's address in every page). |
| `.env.local` (studio PC, not committed) | `CLOUDFLARE_ACCOUNT_ID`, `R2_ACCOUNT_ID`, `R2_BUCKET`, `R2_PRIVATE_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` |

## What lives where

| File | Where | Name | Scrambled |
|---|---|---|---|
| Full-quality master | private bucket | `sculptures/<slug>.glb` | no (never public) |
| Preview (cards, artwork page, all viewers) | public bucket, served as `/m/` | `m/<hash>.bin` | **yes** |
| Hero / About models | public bucket, served as `/m/` | `m/<hash>.bin` | **yes** |
| AR copy (1024 px, real size) | public bucket, served as `/m/` | `m/<hash>.glb` | no (phones need it) |
| Thumbnails, artwork photos | the site's `public/` (also copied to the bucket) | unchanged | no |

`<hash>` = the first 32 hex characters of the uploaded file's SHA-256: not
guessable, and a changed model gets a new name (so these files are cached for
a year). `lib/model-map.ts` (generated, committed) maps each site path to its
`/m/` name.

## How it works

- **`next.config.ts`**: when `R2_PUBLIC_ORIGIN` is set in a production build,
  it (1) rewrites `/m/:file` to `<origin>/m/:file`, (2) makes `/sculptures/`,
  `/previews/`, `/ar/`, `/scan/` and `/hero/` return 404 (they're still in git, so they
  are deployed), (3) sets `MODELS_FROM_R2=1` for the code, and (4) sends
  `CDN-Cache-Control` so Vercel's CDN keeps its own copy of `/m/` files.
- **`lib/assets.ts`**: `modelFile(path)` gives the `/m/` name from
  `lib/model-map.ts` when `MODELS_FROM_R2`, else the plain path.
- **`lib/sculptures.ts`**: `previewModelUrl` and `arModelUrl` use `modelFile`;
  with `MODELS_FROM_R2` every work's `modelUrl` becomes its preview. Locally
  and in the scripts `modelUrl` stays `/sculptures/<slug>.glb`, so new models
  can be checked and thumbnailed before upload.
- **`lib/model-codec.ts`**: the scrambler. `installModelDecoder(GLTFLoader)`
  patches a loader class so it unscrambles files that start with `DFTM` and
  leaves normal GLBs alone. Installed for drei's `useGLTF` by importing
  `components/three/decodeModels.ts` (SculptureScene, HeroScene, modelLoader,
  LightingLab). **A new component that loads models must do the same**, or
  it gets a scrambled file it can't read.
- **`scripts/make-ar-models.mjs`**: AR copies shrink textures to 1024 px.
- **`scripts/make-scan-models.mjs`** (`npm run scan-models`): the 8th Wall scan app's copies, `public/scan/<slug>.glb` = the AR copy
  simplified to at most 100k triangles (meshoptimizer, permissive across texture seams). Run after `ar-models`, before `r2-sync`.

## Adding or replacing a model

```bash
npm run add-model ...          # as before (docs/adding-artworks.md)
npm run preview-models -- <slug>
npm run ar-models -- <slug>
npm run r2-sync                # uploads, rewrites lib/model-map.ts
git add lib/model-map.ts scripts/r2-manifest.json ...  # commit with the change
git push                       # Vercel deploys
npm run r2-sync -- --prune     # after the deploy: delete the old /m/ files
```

**Run `r2-sync` before pushing**: the deployed site asks for the names in
`lib/model-map.ts`, and those must already be in the bucket. `--prune` deletes
bucket files the current catalogue no longer needs; run it only after the new
deployment is live, because the previous one may still use them.

`r2-sync` options: `--dry-run` (list, change nothing), `--all` (upload
everything again), `--prune`. It needs `npx wrangler login` once (or
`CLOUDFLARE_API_TOKEN`) and the bucket names in `.env.local`.
`scripts/r2-manifest.json` records what's uploaded: commit it.

## Model files are not in git (since 2026-11-26)

`public/sculptures/`, `public/previews/`, `public/ar/` and `public/hero/` are
in `.gitignore`: they are not on GitHub and not deployed to Vercel. They live
on the studio PC (the scripts read and write them there) and in R2. They are
still in the git **history** (purging it needs a force-push; not done).

On a new PC, after cloning: download the masters from the private bucket,
then rebuild the rest.

```bash
# each master (slugs are in lib/sculptures.ts):
npx wrangler r2 object get dft-sculpture-masters/sculptures/<slug>.glb --remote --file public/sculptures/<slug>.glb
npm run preview-models && npm run ar-models && npm run scan-models
# hero models: copy public/hero/*.glb from the studio PC (or an older commit:
# git checkout 8b99d3b -- public/hero)
```

## Sending a master to a buyer

```bash
npm run share-model -- bajaj-ganesha        # link valid 48 hours
npm run share-model -- bajaj-ganesha 7d     # up to 7 days (R2's limit)
npm run share-model -- bajaj-ganesha 90m    # m, h or d
```

Prints a signed download link for `sculptures/<slug>.glb` in the private
bucket and when it expires; the browser saves it as `<slug>.glb`. Anyone with
the link can use it until it expires; to cancel all links early, roll or
delete the R2 API token in the dashboard. Signing happens locally
(`lib/r2-sign.ts`). Needs `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`,
`R2_SECRET_ACCESS_KEY` (token: Object Read on `dft-sculpture-masters` only)
and `R2_PRIVATE_BUCKET` in `.env.local`. Never on Vercel.

## Setting up from scratch (for reference)

1. `npx wrangler login`, then `npx wrangler r2 bucket create <public>` and
   `<private>`.
2. Public bucket: CORS (GET/HEAD from `*`, expose `Content-Length`) and a
   public address (`npx wrangler r2 bucket dev-url enable <public>`, or a
   custom domain if the company's domain is ever on this Cloudflare account).
   The private bucket gets no public address.
3. R2 API token (dashboard → R2 → Manage API tokens): Object Read, private
   bucket only. Keys into `.env.local`.
4. `npm run r2-sync`, commit `lib/model-map.ts` + `scripts/r2-manifest.json`.
5. Vercel: `R2_PUBLIC_ORIGIN=<public bucket origin>` (Production + Preview),
   redeploy.

## Not moved / not covered

- The Draco decoder (`/draco/`), `/vendor/` (model-viewer) and the lab
  HTML pages stay on the site.
- Scanning is the separate 8th Wall app (docs/scan-8thwall.md): it loads AR
  copies from `/m/<hash>.glb` here (CORS allowed) via `/api/scan/<slug>`.
