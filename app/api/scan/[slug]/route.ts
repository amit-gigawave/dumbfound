import { getArtist } from "@/lib/artists";
import { MODEL_MAP } from "@/lib/model-map";
import { AR_DEFAULT_CM, sculptures } from "@/lib/sculptures";

/*
 * One work, for the 8th Wall scan app (sculpted-india-ar.vercel.app, a
 * separate project: docs/scan-8thwall.md). A work's scan link is
 * `<app>/?scan=<slug>`; the app asks here for that work only, so a link can
 * never reach another work's model.
 *
 * The model is the work's scan copy on R2: its AR copy (plain GLB, metres,
 * base-centred, turned to its facing) simplified to at most 100k triangles so
 * the phone draws faster (scripts/make-scan-models.mjs); the AR copy if none, always by its hashed /m/ address from
 * lib/model-map.ts, never a local file, so even a local test of the app
 * loads it from R2. Works without an uploaded AR copy get a 404.
 */

/** Where the models and artwork pages are: the live site, also when run locally. */
const ORIGIN = (
  process.env.SCAN_MODEL_ORIGIN ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : "https://dft-sculpture.vercel.app")
).replace(/\/+$/, "");

export const dynamic = "force-static";
export const dynamicParams = false;

const scannable = () =>
  sculptures.filter((w) => w.modelUrl && MODEL_MAP[`/ar/${w.slug}.glb`]);

export function generateStaticParams() {
  return scannable().map((w) => ({ slug: w.slug }));
}

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const w = scannable().find((s) => s.slug === slug);
  const headers = {
    "Access-Control-Allow-Origin": "*",
    "Cache-Control": "public, max-age=60, s-maxage=300, stale-while-revalidate=86400",
  };
  if (!w) return Response.json({ error: "not found" }, { status: 404, headers });
  return Response.json(
    {
      slug: w.slug,
      title: w.title,
      artist: getArtist(w.artistSlug)?.name ?? "",
      // The lighter scan copy (scripts/make-scan-models.mjs, at most 100k triangles) when uploaded, else the AR copy.
      model: ORIGIN + (MODEL_MAP[`/scan/${w.slug}.glb`] ?? MODEL_MAP[`/ar/${w.slug}.glb`]),
      // The AR copy is built this tall (metres = heightCm / 100): the scan app sizes it to the card from this.
      heightCm: w.heightCm ?? AR_DEFAULT_CM,
      page: `${ORIGIN}/artworks/${w.slug}`,
    },
    { headers },
  );
}
