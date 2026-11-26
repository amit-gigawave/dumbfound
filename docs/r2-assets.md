# Models and thumbnails on Cloudflare R2

> **Current decisions and the TODO list are in [`r2-handoff.md`](r2-handoff.md).**

The live site doesn't serve its heavy files itself. Each work's card/viewer
model (`/previews/`), AR copy (`/ar/`) and thumbnail (`/thumbnails/`, or a
photo in `/artworks/`) is loaded from a Cloudflare R2 bucket, under the same
path.

## Current setup (2026-11-26)

| | |
|---|---|
| Cloudflare account | `c25d290cfbd25939cd2202c62c3f9378` |
| Public bucket | `dft-sculpture-assets`, address `https://pub-d2dbe35c493749c5869b7567ef6aaf3a.r2.dev` (temporary, until `assets.<domain>` is connected) |
| Private bucket | `dft-sculpture-masters` (no public address) |
| Vercel | only `NEXT_PUBLIC_ASSET_BASE` = the public bucket's address |
| `.env.local` (studio PC, not committed) | `CLOUDFLARE_ACCOUNT_ID`, `R2_ACCOUNT_ID`, `R2_BUCKET`, `R2_PRIVATE_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` |

## Full-quality masters (private bucket)

The masters (`/sculptures/*.glb`) are NOT in the public bucket and the site
never loads them. With the bucket in use, `lib/sculptures.ts` gives every
viewer the light copy in `/previews/` (same geometry, 1024 px textures) as its
`modelUrl`. Locally (no `NEXT_PUBLIC_ASSET_BASE`) `modelUrl` stays the master,
so new models can be checked and thumbnailed before their preview is built.
In production `/sculptures/` on the site itself returns 404 (`next.config.ts`),
because the masters are still committed in git. The home hero and About models
are deliberately public copies in `/hero/`.

The masters live in a second, **private** R2 bucket (no public domain).
`npm run r2-sync` sends `/sculptures/*` there and everything else to the public
bucket.

### Sending a master to a buyer

```bash
npm run share-model -- bajaj-ganesha        # link valid 48 hours
npm run share-model -- bajaj-ganesha 7d     # up to 7 days (R2's limit)
npm run share-model -- bajaj-ganesha 90m    # m, h or d
```

It prints a signed download link for `sculptures/<slug>.glb` in the private
bucket and when it expires; the browser saves the file as `<slug>.glb`. The
link works for anyone who has it until it expires and can't be revoked early
except by rotating the API token, so keep durations short. Signing happens
locally (`lib/r2-sign.ts`, `aws4fetch`); nothing is sent to Cloudflare until
the link is opened.

Needs in `.env.local`: `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`,
`R2_SECRET_ACCESS_KEY` (an R2 API token with **Object Read** on the private
bucket only) and `R2_PRIVATE_BUCKET`. These are not needed on Vercel any more:
the site no longer signs anything.

## How it works

- `lib/assets.ts` turns a site path into the bucket's address when
  `NEXT_PUBLIC_ASSET_BASE` is set: `/previews/thota-lady.glb` →
  `https://<bucket address>/previews/thota-lady.glb`. `?v=N` is kept, so a bumped
  version still gets a fresh copy.
- `lib/sculptures.ts` keeps site paths in its entries. The scripts read and
  write them and find the files in `public/`. At the end of the file every
  work's `thumbnail` and `usdzUrl` is passed through `assetUrl`, `modelUrl`
  becomes `previewModelUrl()` when the bucket is in use, and `arModelUrl()`
  and `previewModelUrl()` go through `assetUrl` too. The home hero
  (`components/HeroScene.tsx`) and the blog's thumbnails
  (`lib/blog-posts/images.ts`) do the same.
- `next.config.ts` allows the bucket's host for `next/image`, so thumbnails are
  still resized and converted by the image optimiser.
- Link previews (`app/artworks/[slug]/opengraph-image.tsx`) read the thumbnail
  from `public/` when it's there and fetch it from the bucket otherwise.
- The `/scan` image-target files (`/scan/targets.mind.gz` and the target JPGs)
  and `/artworks/` are uploaded too. The bucket's CORS must expose
  `Content-Length` so the scan page's download progress works.
- Not moved: the Draco decoder (`/draco/`), `/vendor/` (MindAR), the 8th Wall
  `/scan8/` app, artist portraits, and the lab pages' own model paths.

**Set `NEXT_PUBLIC_ASSET_BASE` on Vercel only** (Production and Preview), not
in `.env.local`. Locally everything then still comes from
`public/`, so a new or replaced model can be checked, rendered into a thumbnail
and turned into an AR copy before it's uploaded. The variable must be there at
build time and at runtime: `next.config.ts` reads it when the server starts.

## Uploading

```bash
npm run r2-sync              # new or changed files only
npm run r2-sync -- --dry-run # list what would be sent
npm run r2-sync -- --all     # send everything again
```

It uploads every file the catalogue refers to: each work's thumbnail and model,
and for 3D works `/previews/<slug>.glb` and `/ar/<slug>.glb`, plus every file in
`public/thumbnails/` (the blog uses those by slug). Each one gets the right
content type and the same cache header the site uses (a day, then revalidated
in the background). A file whose contents haven't changed since the last upload
is skipped. `scripts/r2-manifest.json` records what's been sent: commit it.

**Run it before pushing** any change that adds or replaces a model or
thumbnail. Otherwise the live site asks the bucket for a file that isn't there
yet.

It needs:

- `R2_BUCKET=<bucket name>` in `.env.local`
- a Cloudflare login for Wrangler: `npx wrangler login` once (it opens the
  browser), or `CLOUDFLARE_API_TOKEN` set to a token with R2 edit rights

## Setting up the bucket (once)

1. Create the bucket: `npx wrangler r2 bucket create <name>`.
2. Give it a public address: a custom domain (Cloudflare dashboard → R2 → the
   bucket → Settings → Custom Domains). The `r2.dev` address works for testing
   but is rate-limited and not cached, so it isn't for the live site.
3. Allow the site to read it from the browser (CORS). The 3D viewers fetch the
   models with `fetch`, and the artworks views read thumbnail pixels on a
   canvas, so without CORS models don't load and the views break. Dashboard →
   the bucket → Settings → CORS policy:

   ```json
   [
     {
       "AllowedOrigins": ["*"],
       "AllowedMethods": ["GET", "HEAD"],
       "AllowedHeaders": ["*"],
       "MaxAgeSeconds": 86400
     }
   ]
   ```

4. Upload everything: `npm run r2-sync`.
5. On Vercel, set `NEXT_PUBLIC_ASSET_BASE=https://<custom domain>` (no
   trailing slash) for both projects and redeploy.
