import type { NextConfig } from "next";

// Models, thumbnails and the Draco decoder are replaced in place under the same
// file names, so cache for a day and revalidate in the background afterwards
// (repeat visits load instantly; updated files show up within a day).
const staticAsset = [
  {
    key: "Cache-Control",
    value: "public, max-age=86400, stale-while-revalidate=2592000",
  },
];

// Old artwork addresses (renamed 2026-11-16 to match the works' titles) → new ones,
// so earlier links and QR codes keep working.
const renamedArtworks: [string, string][] = [
  ["telangana-woman", "thota-lady"],
  ["sacred-gaze", "thota-pandit"],
  ["khanna-untitled-seated-man", "khanna-seated-bandsman-with-horn"],
  ["sugandh-elephant-kite", "sugandh-meri-patang"],
  ["head-a", "shah-head-with-bared-teeth"],
  ["head-c", "shah-head-with-pinpoint-eyes"],
  ["head-e", "ghosh-head-in-fragments"],
  ["head-g", "thota-dark-green-saree-lady"],
  ["female-with-blue-saree", "thota-blue-saree"],
  ["female-head", "thota-yellow-saree-lady"],
  ["meditating", "sansanwal-levitation"],
  ["female-with-green-saree", "thota-female-in-dotted-saree"],
  ["khanna-untitled-horn-player", "khanna-trumpeter"],
  ["yusuf-untitled-sewing-machine", "yusuf-the-tailor"],
  ["yusuf-untitled-cat", "yusuf-polka-dot-cat"],
  ["khanna-untitled-bandsman", "khanna-patinder-rawat-trumpet-walae"],
  ["khanna-untitled-trumpeter", "khanna-patinder-ji-haran-walla"],
  ["untitled-figure-with-spear", "shah-man-from-moon"],
  ["thota-female-head-05", "thota-female-head-with-side-braid"],
  ["untitled-bandsman-in-red", "khanna-bandwalla"],
  ["thota-untitled-head-polka-dot", "thota-female-head-with-polka-dot-collar"],
  ["thota-female-head-10", "thota-ruby-saree-lady"],
  ["thota-untitled-head-with-turban", "thota-male-head-with-blue-turban"],
  ["thota-untitled-head-with-nose-ring", "thota-bronze-female-head-with-long-hair"],
  ["thota-female-head-07", "thota-female-head-with-nose-ring"],
];

// The R2 bucket the models and thumbnails come from in production (lib/assets.ts).
const assetHost = process.env.NEXT_PUBLIC_ASSET_BASE
  ? new URL(process.env.NEXT_PUBLIC_ASSET_BASE)
  : undefined;

// Models in production: the public R2 bucket's address (Vercel env, server
// only, e.g. https://pub-….r2.dev). When set, pages load models from
// /m/<hash> on this site and /m/ is rewritten to the bucket, so the bucket's
// address never appears in a page (lib/assets.ts).
const r2Origin = (process.env.R2_PUBLIC_ORIGIN ?? "").replace(/\/+$/, "");
const modelsFromR2 = process.env.NODE_ENV === "production" && r2Origin !== "";

// Hashed model files never change (a changed model gets a new name).
const immutable = [
  { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
  // Lets Vercel's CDN keep its own copy instead of asking R2 every time.
  { key: "CDN-Cache-Control", value: "public, max-age=31536000, immutable" },
];

/** The 8th Wall scan app (a separate project: docs/scan-8thwall.md). */
const SCAN_APP = "https://sculpted-india-ar.vercel.app";

const nextConfig: NextConfig = {
  // Inlined into server and browser code alike (lib/assets.ts).
  env: { MODELS_FROM_R2: modelsFromR2 ? "1" : "" },
  // Local images may carry ?v=N, so a changed thumbnail gets a new address
  // and browsers and the image optimiser don't keep showing the old one.
  // In production thumbnails come from the R2 bucket (lib/assets.ts). Spelled
  // out rather than `new URL(...)`, which would only allow addresses without
  // a query and so turn away every thumbnail with ?v=N.
  images: {
    localPatterns: [{ pathname: "/**" }],
    remotePatterns: assetHost
      ? [
          {
            protocol: assetHost.protocol.slice(0, -1) as "http" | "https",
            hostname: assetHost.hostname,
            port: assetHost.port,
            pathname: "/**",
          },
        ]
      : [],
  },
  // The collection used to live at /gallery.
  async redirects() {
    return [
      { source: "/gallery", destination: "/artworks", permanent: true },
      // Scanning moved to the 8th Wall app (docs/scan-8thwall.md); a work's
      // own scan link is <app>/?scan=<slug>.
      { source: "/scan", destination: SCAN_APP, permanent: false },
      { source: "/scan8/:path*", destination: SCAN_APP, permanent: false },
      { source: "/gallery/:path*", destination: "/artworks/:path*", permanent: true },
      ...renamedArtworks.map(([from, to]) => ({
        source: `/artworks/${from}`,
        destination: `/artworks/${to}`,
        permanent: true,
      })),
    ];
  },
  // With models from R2: /m/ comes from the bucket. The model folders are
  // still in the repo (so deployed); hide them, so models are only reachable
  // under their hashed names: masters (/sculptures/) only go out as expiring
  // links (npm run share-model), previews/hero only scrambled, AR copies only
  // under /m/.
  async rewrites() {
    if (!modelsFromR2) return [];
    const hidden = ["sculptures", "previews", "ar", "scan", "hero"].map((dir) => ({
      source: `/${dir}/:path*`,
      destination: "/_not-found-models",
    }));
    return {
      beforeFiles: [
        ...hidden,
        { source: "/m/:file", destination: `${r2Origin}/m/:file` },
      ],
      afterFiles: [],
      fallback: [],
    };
  },
  async headers() {
    return [
      { source: "/sculptures/:path*", headers: staticAsset },
      {
        source: "/m/:file",
        headers: [
          ...immutable,
          // The 8th Wall scan app (another domain) loads AR copies from here.
          { key: "Access-Control-Allow-Origin", value: "*" },
        ],
      },
      { source: "/thumbnails/:path*", headers: staticAsset },
      { source: "/draco/:path*", headers: staticAsset },
    ];
  },
};

export default nextConfig;
