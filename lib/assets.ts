/*
 * Where the heavy files come from: 3D models, their AR and card copies, and
 * the artwork images. In production they are served from a Cloudflare R2
 * bucket, not from the site itself. NEXT_PUBLIC_ASSET_BASE is the bucket's
 * public address (e.g. https://assets.example.com, no trailing slash). Set it
 * on Vercel only: without it (local dev, the scripts) everything comes from
 * public/ as before, so a new model can be checked locally before it's uploaded.
 *
 * Upload new or changed files with `npm run r2-sync` BEFORE pushing a change
 * that refers to them (docs/r2-assets.md).
 */

/** Folders under public/ that live in the bucket, under the same paths. */
export const ASSET_DIRS = ["/hero/", "/thumbnails/", "/previews/", "/ar/", "/artworks/", "/scan/"];

const BASE = (process.env.NEXT_PUBLIC_ASSET_BASE ?? "").replace(/\/+$/, "");

/** `/sculptures/x.glb?v=2` → `<bucket>/sculptures/x.glb?v=2` when the bucket is in use. */
export const assetUrl = (path: string) =>
  BASE && ASSET_DIRS.some((dir) => path.startsWith(dir)) ? BASE + path : path;

/**
 * The full-quality masters (/sculptures/) are NOT in ASSET_DIRS: in production
 * they sit in a private bucket and are only reachable through
 * /api/artworks/<slug>/model, which redirects to a short-lived signed URL.
 */
export const protectedModelUrl = (slug: string, modelUrl: string) =>
  BASE ? `/api/artworks/${slug}/model${modelUrl.match(/\?v=\d+/)?.[0] ?? ""}` : modelUrl;

/** The bucket's origin, or "" when files are served from public/. */
export const assetBase = BASE;
