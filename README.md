# Sculpted India

A catalogue website for artists and their works, with 3D viewing and "View in AR" for works that have a model.
The platform is multi-artist and not tied to one medium. Each work can be a photograph or a 3D model.

The name, tagline and contact details are set in `lib/site.ts` and used everywhere from there.

Reference: https://www.sculptedindia.com/

## Tech stack

- **Framework:** Next.js 16 (App Router, Turbopack), React 19, TypeScript
- **3D:** three.js, React Three Fiber, drei. Models are Draco-compressed GLBs, and the decoder is self-hosted in `public/draco`.
- **Motion:** GSAP, Motion, Lenis
- **Styling:** Tailwind CSS 4

## Getting started

Needs Node.js 24.

```bash
npm install --legacy-peer-deps   # also copies the Draco decoder to public/draco
npm run dev                      # http://localhost:3000
```

Only one `next dev` can run per checkout. A second one fails on the `.next/dev/lock` file.
To test on a phone, open the "Network" address that `npm run dev` prints. AR itself needs the live `https://` site (see [docs/adding-artworks.md](docs/adding-artworks.md#things-to-know-about-ar)).

### Testing AR from your computer

The "View in AR" QR code on desktop is scanned by a phone, so it can't point at `localhost`, and AR needs `https://`. `npm run tunnel` opens an ngrok tunnel to the dev server and points the QR code at it.

One-time setup, in `.env.local` (not committed):

```bash
NGROK_AUTHTOKEN=<token>             # https://dashboard.ngrok.com/get-started/your-authtoken
NGROK_DOMAIN=<name>.ngrok-free.app  # optional, https://dashboard.ngrok.com/domains
```

Each free ngrok account gets one permanent domain. With `NGROK_DOMAIN` set, the address stays the same on every run. Without it, it changes each time.

```bash
npm run dev       # terminal 1
npm run tunnel    # terminal 2: prints the https:// address
```

The script writes the address into `NEXT_PUBLIC_SITE_URL` in `.env.local`, which the QR code uses. Refresh the page after it starts. On the free plan the phone sees an ngrok "Visit Site" page once; tap through to reach the site.

**Production** (`main`, deployed by Vercel at https://dumbfound.vercel.app) needs none of this. `NEXT_PUBLIC_SITE_URL` is unset there, so the QR code uses the page's own address.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build and server |
| `npm run lint` | ESLint |
| `npm run add-model -- <file>` | Adds a 3D work from a `.glb`, `.usdz` or `.usdc`: Blender conversion, model checks and fixes, compression, catalogue entry, thumbnail, facing check and AR copy. `--slug <slug> --replace` swaps a work's model; `--slug <slug> --facing 180` turns one |
| `node scripts/pack-ao.mjs <model.glb> <ao.png> <out.glb>` | Packs a baked ambient occlusion map into a model (red channel of its metallic-roughness texture, set as the occlusion map) before `add-model`; used for Ruby Saree Lady |
| `npm run check-model -- <file>` | Reports on a model's checks (opaque, single-sided, colour layers, winding, texture size) without changing anything |
| `npm run add-work` | Interactive helper for photo-only works: resizes the image and adds the entry |
| `npm run thumbnails -- [slug]` | Renders thumbnails of 3D works with Puppeteer. The dev server must be running. Leave out the slug to redo all of them |
| `npm run ar-models -- [slug]` | Builds the AR copies of 3D works (`public/ar/`): real size from `heightCm`, facing front, on the floor |
| `npm run scan-models -- [slug]` | Builds the scan app's lighter copies (`public/scan/`): the AR copy at most 100k triangles |
| `node scripts/studio-targets.mjs --out <folder> [slug…]` / `studio-cards.mjs` | Pictures, ready-made targets and `?scan=` QR codes for the 8th Wall scan app ([docs/scan-8thwall.md](docs/scan-8thwall.md)) |
| `npm run tunnel -- [--port 3000]` | ngrok tunnel to the dev server, for testing the AR QR code from a phone (see above) |
| `npm run r2-sync -- [--dry-run] [--all]` | Uploads masters to the private R2 bucket and the hashed (previews scrambled) models and images to the public one, and rewrites `lib/model-map.ts`. Run it before pushing a change that refers to new files; `--prune` after the deploy removes files no longer needed. See [docs/r2-assets.md](docs/r2-assets.md) |
| `npm run share-model -- <slug> [48h\|7d\|90m]` | Prints an expiring download link (max 7 days) for one work's full-quality model in the private R2 bucket, to send to a buyer. The site itself only shows the lighter previews. Needs the R2 keys in `.env.local`. See [docs/r2-assets.md](docs/r2-assets.md) |

## Routes

| Route | Page |
| --- | --- |
| `/` | Home: scroll-driven hero with the finished sculpture, About Sculpted India (a statement and the opening of the story, from `lib/about.ts`), featured works (those marked `featured` except the hero's work, topped up to three from `FEATURED_EXTRA`), ten artists, a To scale shelf (the twelve works in `TO_SCALE` standing on one shelf at their real heights, with 50 cm guides, a label on hover and a link into True scale; `components/home/ToScaleShelf.tsx` fits the row to the width on wider screens and scrolls on phones), an artist quote, events (Recent exhibitions when nothing is coming up). Tiles turn the work on hover. Its sentence-case buttons, links and labels now apply site-wide (the `body .btn` block in `globals.css`; `btn-hollow` is the outlined second button) |
| `/artists`, `/artists/[slug]` | Artist list and artist pages. An artist page opens with the portrait beside the name, birth, role and summary; sticky section links (`components/artist/ArtistSectionNav.tsx`, the one on screen underlined) lead to Works (eight, then See all; a Same size / To scale switch puts the works with a height on one shelf, `ArtistWorks.tsx`), Biography with education, honours and collections, In the artist's words, Exhibitions (events naming the artist) and Writing (blog posts about them). Sections without content are left out |
| `/artworks`, `/artworks/[slug]` | Artwork grid, grouped by what the works show (heads together, then full figures, then animals and objects; each work's `form`), with an artist filter as selection pills (choosing one shuffles the grid: the cards that stay glide to their new places, `ShuffleGrid`), in catalogue order (Thota Vaikuntam first, then artists A–Z, works with details first; `lib/catalogue-order.ts`), and artwork pages, which open in 3D (with a Photo switch) and offer AR at the work's real height. A floating pill switches the page between Artworks (the grid), Spotlight (`?view=spotlight`: one work per screen; with a mouse or trackpad each wheel gesture glides slowly to the next work, with the text kept still and plain (touch screens keep native swiping); the model and the text swapping sides from slide to slide, with search and artist chips, the current work turning live in 3D, a rail with a large hover preview, up/down buttons and arrow keys to step through; it remembers the work on screen for the browser session, so switching views or going Back returns to it) and True scale (`?view=scale`: a full-screen stage with every work with a recorded height side by side at real size beside a cm ruler; the works away from the focus point dim back (the point travels with the scroll, so the first works are in focus as the page opens); drag, the wheel, the arrow keys or the side buttons walk the line; hovering a work turns it into its 3D model, which the visitor drags to rotate (a click still opens the work); a button in the top-right corner (the chosen artist's name and face) opens a turning disc of artists' faces: the slot at the top holds the choice and a dark label in the middle names it; turn the disc or click a face to bring it to the top. It shows one artist's works at a time and keeps the choice in `?artist=`; the same dial can sit open in the page (`rotary-inline`), and other dial designs are compared on `/lab/dials`) |
| `/events` | Upcoming and past exhibitions |
| `/blog`, `/blog/[slug]` | Blog: artists' lives, art explained, and the works in the collection, grouped by category (see [Writing a blog post](#writing-a-blog-post)) |
| `/blog/feed.xml` | RSS feed of the blog |
| `/about` | About the platform |
| `/contact` | Artwork enquiry form: which work (optional; preselected from `?work=`), name, email and message. It opens WhatsApp (to `site.phone`) or the visitor's mail app (to `site.email`) with the message filled in |
| `/scan` | Redirects to the 8th Wall scan app (https://sculpted-india-ar.vercel.app), a separate project. Each work has its own link `?scan=<slug>`; the app gets the work and its R2 model from `/api/scan/<slug>`. See [docs/scan-8thwall.md](docs/scan-8thwall.md) |
| `/artworks/thumb/[slug]` | Hidden page that `npm run thumbnails` renders thumbnails from |
| `/sitemap.xml`, `/robots.txt` | Built from the catalogue by `app/sitemap.ts` and `app/robots.ts` |
| `/lab/*` | Internal design comparison pages. They are not linked anywhere and are not indexed. `/lab/home-b.html` is a static, self-contained dark home page concept for review (`public/lab/home-b.html`, cut-out images in `public/lab/home-b/img`; 3D from `/previews` via the self-hosted model-viewer) |

`/gallery/*` redirects to `/artworks/*`.

## Project structure

```
app/                    Routes (see above); favicon.ico, icon.png and apple-icon.png are the site icons;
                        opengraph-image.tsx draws the default link preview (artwork and artist
                        pages use their own image)
assets/                 Files read at build time: the Marcellus font (OFL) and the image for the link preview
components/
  HeroScroll.tsx        Home hero: sculpture that moves with the scroll
  HeroScene.tsx         3D scene for the hero
  SculptureScene.tsx    Shared 3D viewer (auto-frames models with the `fit` prop)
  ThumbnailStage.tsx    Scene used to render thumbnails
  ARButton.tsx          AR: Android in-browser AR (WebXRStage, Scene Viewer fallback), iOS Quick Look, QR code on desktop
  WebXRStage.tsx        Guided in-browser AR session on Android (model-viewer), with on-screen guidance
  SearchDialog.tsx      Site search
  Navbar (page links, search and a dark Enquire button to /contact; on phones Enquiry stays in the menu), Footer, EnquiryBand (WhatsApp / email call to action above the footer), PageHeader, MobileMenu, Contact, Magnetic, RevealObserver
  gallery/              Artwork and artist tiles, artwork stage, artist filter, portrait fan
    views/              The Spotlight and True scale views of /artworks, and their data types
  about/ contact/ events/  Page sections
  three/                Model loader (Draco), studio lighting, and the artwork tiles'
                        hover previews (TilePreview), which share one WebGL renderer
  lab/                  Components for the /lab pages
lib/
  site.ts               Name, tagline, navigation, contact details, public site URL
  artists.ts            Artists (facts must be sourced; `placeholder` entries fill the layout)
  sculptures.ts         Artworks: the catalogue behind every page, search and AR
  events.ts             Exhibitions
  blog.ts               Blog types, categories and helpers; the list of posts
  blog-posts/           One file per blog post (facts must be sourced)
  jsonLd.ts             Shared schema.org structured data (organisation, breadcrumbs)
  search.ts             Search over artists and works
scripts/
  add-model.mjs         `npm run add-model`
  check-model.mjs       `npm run check-model`
  add-work.mjs          `npm run add-work`
  lib/                  Shared by the above: catalogue editing, model checks, Blender
  make-thumbnails.mjs   `npm run thumbnails`
  make-ar-models.mjs    `npm run ar-models`
  make-scan-models.mjs  `npm run scan-models`
  tunnel.mjs            `npm run tunnel` (ngrok)
  copy-draco.mjs        postinstall: copies three's Draco decoder to public/draco
public/
  sculptures/           GLB models (the web viewer). Raw .usdz/.usdc scans are dropped here
                        for conversion but not committed
  ar/                   AR copies of the models, in metres (built by `npm run ar-models`)
  scan/                 scan-app copies, at most 100k triangles (built by `npm run scan-models`)
  vendor/               model-viewer 4.3.1 (Apache-2.0), loaded only for AR on Android
  thumbnails/           Rendered thumbnails of 3D works (WebP)
  artworks/             Photos of works without a model
  artists/              Artist portraits
  logos/                Wordmark shown in the navbar (from sculptedindia.com)
docs/
  adding-artworks.md    How to add artworks and artists
  ar-qr-plan.md         Plan: scan a QR code to see a work in AR (not built yet)
  scan-8thwall.md       Scanning a work's picture: the 8th Wall app, ?scan= links, /api/scan
  architecture-components.html / .png   Diagram: every link, its components, how the 3D parts talk, the scan app
  lighting-progress.md  Handoff: how the 3D works are lit, settings per work, what is open
  session-2026-11-17.md Record of the 2026-11-17 session and its to-dos (new models, lighting)
```

## Content

All content lives in `lib/`. Components don't hold any content.
To add or change artworks and artists, follow **[docs/adding-artworks.md](docs/adding-artworks.md)**.

## Notes

- `project.md` is the original design brief. It describes a single-page site that was never built in that form. This README describes the code as it is now.
- `.glb-backup/` holds the uncompressed source models. It is ignored by git.
- Static models, thumbnails and the Draco files are cached for a day (`next.config.ts`).

## To do

- **PRIORITY — fix the failing Vercel builds of the live site.** Since 2026-11-25 every deploy in the `amit-gigawaveios-projects` team fails, on both projects (`dumbfound` = dumbfound.vercel.app, and `dumbfound-lhv6`), for the branch and for `main` (`888c302`, `82dc7f4`, `3d83b2a`). The last good deploy there was `d280163`, so dumbfound.vercel.app is still on that version: old Seated Bandsman model and thumbnail, old model file names, background switching on the artwork page. The same commits build locally and deploy fine on Ayan's Vercel (`ayan-alis-projects/dft-sculpture`, Next 16.1.6 + Turbopack), so the cause is probably that team's project settings, env vars or plan limits, not the code. Suspect first: `NEXT_PUBLIC_ASSET_BASE` set on that project before the R2 bucket exists (see [docs/r2-assets.md](docs/r2-assets.md)). Next step: someone with access to that team gets the build log (`npx vercel inspect dpl_7TTy79pVu3EncRPGz7ptxEW5UUaF --logs`, or the deployment page on vercel.com), then fix and redeploy.
- **Admin panel for adding works.** Plan a panel where a non-developer can add an artist or work (details, photos, 3D model) without editing `lib/` or running the conversion scripts by hand. To plan: where the content lives instead of `lib/*.ts`, sign-in, model upload and conversion (USD → GLB, Draco, AR copy, thumbnail), and how changes reach the live site. Today's manual steps are in [docs/adding-artworks.md](docs/adding-artworks.md).

## License

All Rights Reserved © 2026 Sculpted India

## Writing a blog post

Each post is a file in `lib/blog-posts/`, added to the list in `lib/blog.ts`. It is data: a category (Artists' lives, Art explained or In the collection), a title, a description, dates, tags, a share image (a work's thumbnail, or an openly licensed artist portrait with its credit, via `thumb()` / `portrait()`), the works and artists the post is about, its sources and a body of blocks (`h2`, `p`, `ul`/`ol`, `work`, `quote`, `faq`). Two or more `work` blocks in a row become a gallery. Links in text are written `[label](/path)`.

- **Facts need sources**, as everywhere on the site. List them in `sources` (shown at the end of the post), note anything disputed in the comment at the top of the file, and leave out anything you can't source. No superlatives or claims the sources don't make.
- **For search:** put the main keyword (usually the artist's name) in the slug, the title (under about 60 characters), the description (under 160) and the first paragraph. Phrase `h2`s and FAQ questions the way people search, and link every named work and artist into the site.
- Each post gets, automatically: a canonical URL, Open Graph article tags, `BlogPosting`, `BreadcrumbList` and (with an `faq` block) `FAQPage` structured data, a table of contents, a sitemap entry with its date, an RSS item, and a "From the blog" link on the pages of the artists in `artistSlugs`.
