import { AwsClient } from "aws4fetch";
import { sculptures } from "@/lib/sculptures";

/*
 * GET /api/artworks/<slug>/model
 *
 * The full-quality master models live in a PRIVATE R2 bucket (no public URL).
 * This route checks the request and answers with a 302 redirect to a signed
 * URL that works for a few minutes, so the browser downloads straight from R2
 * and no model bytes pass through the site. The viewer just uses this address
 * as the model URL; the loaders follow the redirect (bucket CORS allows it).
 *
 * Server-only env (Vercel): R2_ACCOUNT_ID, R2_ACCESS_KEY_ID,
 * R2_SECRET_ACCESS_KEY, R2_PRIVATE_BUCKET. Without them (local dev) it
 * redirects to the file under public/sculptures/.
 */

export const dynamic = "force-dynamic";

const EXPIRES_SECONDS = 300;
const LIMIT = 40; // requests per IP per minute (best effort: per server instance)
const WINDOW_MS = 60_000;
const hits = new Map<string, { n: number; reset: number }>();

const tooMany = (ip: string) => {
  const now = Date.now();
  const h = hits.get(ip);
  if (!h || now > h.reset) {
    if (hits.size > 5000) hits.clear();
    hits.set(ip, { n: 1, reset: now + WINDOW_MS });
    return false;
  }
  return ++h.n > LIMIT;
};

const NO_STORE = { "Cache-Control": "private, no-store" };
const refuse = (status: number, message: string) =>
  new Response(message, { status, headers: NO_STORE });

export async function GET(
  req: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const work = sculptures.find((s) => s.slug === slug);
  if (!work?.modelUrl) return refuse(404, "Not found");

  // Only the site's own pages may ask: a model loaded by a viewer is a
  // same-origin fetch. Typing the address in the browser (Sec-Fetch-Site:
  // none), another site, or a bare script is refused. Plain curl sends no
  // such header and is refused too.
  const site = req.headers.get("sec-fetch-site");
  const origin = req.headers.get("origin");
  const host = req.headers.get("host");
  const sameOrigin =
    site === "same-origin" || (origin !== null && new URL(origin).host === host);
  if (!sameOrigin && process.env.NODE_ENV === "production") {
    return refuse(403, "Forbidden");
  }

  const ip = (req.headers.get("x-forwarded-for") ?? "unknown").split(",")[0].trim();
  if (tooMany(ip)) return refuse(429, "Too many requests");

  const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_PRIVATE_BUCKET } =
    process.env;
  const version = new URL(req.url).search; // ?v=N, so a replaced model is a new address

  if (!R2_ACCOUNT_ID || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY || !R2_PRIVATE_BUCKET) {
    if (process.env.NODE_ENV === "production") return refuse(503, "Storage not configured");
    // Local dev: the master is under public/sculptures/.
    return new Response(null, {
      status: 302,
      headers: { ...NO_STORE, Location: `/sculptures/${slug}.glb${version}` },
    });
  }

  const aws = new AwsClient({
    accessKeyId: R2_ACCESS_KEY_ID,
    secretAccessKey: R2_SECRET_ACCESS_KEY,
    service: "s3",
    region: "auto",
  });
  const target = new URL(
    `https://${R2_PRIVATE_BUCKET}.${R2_ACCOUNT_ID}.r2.cloudflarestorage.com/sculptures/${slug}.glb`,
  );
  target.searchParams.set("X-Amz-Expires", String(EXPIRES_SECONDS));
  const signed = await aws.sign(target.toString(), {
    method: "GET",
    aws: { signQuery: true },
  });

  return new Response(null, {
    status: 302,
    headers: { ...NO_STORE, Location: signed.url },
  });
}
