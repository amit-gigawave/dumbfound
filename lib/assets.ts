/*
 * Where the heavy files come from.
 *
 * MODELS (previews, AR copies, hero models): in production they load from
 * the site's own domain under hashed names, /m/<hash>.bin|.glb, which Vercel
 * rewrites to the Cloudflare R2 bucket (next.config.ts). The bucket's address
 * never appears in the page. Previews and hero models are scrambled
 * (lib/model-codec.ts); AR copies are plain. This is on when R2_PUBLIC_ORIGIN
 * is set on Vercel (next.config.ts turns it into MODELS_FROM_R2). Locally and
 * in the scripts models come from public/ under their plain names.
 *
 * IMAGES (thumbnails, artwork photos, /scan targets): served by the site from
 * public/, unless NEXT_PUBLIC_ASSET_BASE is set (then from that address; not
 * used at the moment, because it would expose the bucket's address).
 *
 * Upload new or changed files with `npm run r2-sync` BEFORE pushing a change
 * that refers to them: it also writes lib/model-map.ts (docs/r2-assets.md).
 */
import { MODEL_MAP } from "./model-map.ts";

/** Folders under public/ that can be served from NEXT_PUBLIC_ASSET_BASE. */
export const ASSET_DIRS = ["/thumbnails/", "/artworks/", "/scan/"];

/** True in production builds with R2_PUBLIC_ORIGIN set (see next.config.ts). */
export const MODELS_FROM_R2 = process.env.MODELS_FROM_R2 === "1";

/**
 * `/previews/x.glb?v=2` → `/m/<hash>.bin` when models come from R2; the plain
 * path otherwise (and for a model that hasn't been uploaded yet).
 */
export const modelFile = (path: string) =>
  (MODELS_FROM_R2 && MODEL_MAP[path.split("?")[0]]) || path;

const BASE = (process.env.NEXT_PUBLIC_ASSET_BASE ?? "").replace(/\/+$/, "");

/** `/sculptures/x.glb?v=2` → `<bucket>/sculptures/x.glb?v=2` when the bucket is in use. */
export const assetUrl = (path: string) =>
  BASE && ASSET_DIRS.some((dir) => path.startsWith(dir)) ? BASE + path : path;

/*
 * The full-quality masters (/sculptures/) are never served: they sit in a
 * private bucket and the site never loads them (lib/sculptures.ts gives the
 * viewers the previews instead). A buyer gets one through an expiring signed
 * link: npm run share-model (lib/r2-sign.ts).
 */

/** The bucket's origin, or "" when files are served from public/. */
export const assetBase = BASE;
