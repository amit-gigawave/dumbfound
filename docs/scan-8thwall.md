# Scanning a work: the 8th Wall app

Scanning a work's picture is done by a separate 8th Wall app, not by this
site. As of 2026-11-27 the site's own MindAR scanner (`/scan`, `/scan8`,
`/lab/image-ar`) is removed, and `/scan` redirects to the app.

| | |
|---|---|
| App | https://sculpted-india-ar.vercel.app (Vercel project `sculpted-india-ar`) |
| Source | `C:\Users\Tharu\Documents\8th Wall\Sculpted_India` (8th Wall / Niantic Studio project, own git repo; how-to in its `src/scan-controller.README.md`) |
| Engine | the self-hosted open 8th Wall engine (`@8thwall/engine-binary`), no app key |
| Print material | `C:\Users\Tharu\Documents\8th Wall\Sculpted_India_all` (`print/`, `qr/`, `cards.csv`) |

## One work per link

Each work has its own link: `https://sculpted-india-ar.vercel.app/?scan=<slug>`.
The link loads that work's picture target only, so it opens nothing else.
The first printed cards carry `?work=<slug>`, which is read the same way.
Opened without a link, the app says so and points to `/artworks`.

After the work is placed on its picture, **Back to the artwork** returns to
`/artworks/<slug>` on this site.

## What comes from where

```
phone ──?scan=<slug>──► 8th Wall app
                         ├─ image-targets/<slug>.json   (in the app; added in the 8th Wall editor)
                         └─ GET <site>/api/scan/<slug>  (this site: app/api/scan/[slug]/route.ts)
                              → { slug, title, artist, page, model }
                                                         model = <site>/m/<hash>.glb → R2
```

- **Picture targets** live in the 8th Wall project and are added in the
  8th Wall editor. **The target's name must be the work's slug.**
- **`/api/scan/<slug>`** (static, one file per 3D work; unknown slug → 404)
  gives the title, artist, the work's page and its **AR copy on R2**: the
  hashed `/m/<hash>.glb` from `lib/model-map.ts`, never a local file, so even
  a local test of the app loads it from R2. `<site>` is the live site
  (`VERCEL_PROJECT_PRODUCTION_URL`, or `SCAN_MODEL_ORIGIN`, default
  `https://dft-sculpture.vercel.app`).
- `/m/` files send `Access-Control-Allow-Origin: *` (next.config.ts) so the app,
  on its own domain, can load them. The bucket's address stays hidden.
- The app gets the work's **scan copy** (`public/scan/<slug>.glb`, `npm run scan-models`): the AR copy simplified to
  at most 100k triangles (2026-11-30: the phone drew only 19-40 fps; some AR copies have 0.8-3.2M triangles).
- No model ships with the app. A model updated here (`npm run ar-models`, `npm run scan-models`,
  `npm run r2-sync`, deploy) shows in the app within minutes, without
  rebuilding the app.

## Adding a work to the scanner

1. The work is on the site with its AR copy on R2 (`docs/adding-artworks.md`,
   `docs/r2-assets.md`), and the site is deployed.
2. Picture to print and upload: `node scripts/studio-targets.mjs --out "<folder>" <slug>`
   (writes `print/<slug>.jpg`, plus a ready-made target in `image-targets/`).
3. In the 8th Wall editor: add an Image Target from that picture and **name it
   `<slug>`**. (Or copy the ready-made `image-targets/<slug>*` files into the
   project's `image-targets/`.)
4. Deploy the app: `./deploy.sh` in the app folder (Git Bash).
5. QR code for the card: `node scripts/studio-cards.mjs --out "<folder>" <slug>`
   (links to `?scan=<slug>`).

## All cards on one page

```bash
node scripts/scan-cards-sheet.mjs --targets "C:/Users/Tharu/Documents/8th Wall/Sculpted_India/image-targets" --out "C:/Users/Tharu/Documents/8th Wall/Sculpted_India_all"
```

Writes `scan-cards.html` (one self-contained page) and `scan-cards.pdf`: every
work that has a target in the app, as a print card with the exact picture the
app looks for and a QR code to its scan link, **one card to an A4 page**
(since 2026-11-28; A3 isn't available and a bigger picture can be read from
further away). The picture prints 180 x 240 mm and the link carries
`&card=240`, the printed picture's height in mm, which the app needs to show
the work at real size (without `&card=` it assumes the first cards' 132.5 mm).
Print at 100% ("actual size", not "fit to page"), on matt paper, flat; a ruler
on the printed picture should read 240 mm. The cards for the old small print
keep their old `?scan=<slug>` links and still work. Works without a target are
listed at the end of the page. Ganesha's target is a crop of a square upload,
so its cropped picture is printed. The last run is in
`Sculpted_India_all/a4-one-per-page/`.

`--edge` writes the cards with a detailed frame around the picture (targets
named `<slug>-edge`, made by `node scripts/studio-targets.mjs --out <folder>
--edge` and copied into the app's `image-targets/`); their links add `&edge=1`.
Last run: `Sculpted_India_all/a4-edge-detail/`. Why and what was measured:
the app's `docs/scan-stability.md`.

## Order when both change

The site first (the app asks it for every work), then the app.

## Limits

- The engine watches only a few targets at once (8 blanked the camera); one
  target per link avoids that entirely.
- The camera needs `https://` on a phone.
- Placement needs world tracking; the work stays where it was placed after the
  picture leaves view.

## State at the end of 2026-11-30 (for the next session)

- **The scan app's default is now "map the space, then lock it"** (move the phone around the card for a few seconds,
  then the work is placed once and the card is never read again). Link options and everything tried are in the app's
  `docs/scan-stability.md` (newest section: "HANDOVER 2026-11-30") and `src/scan-controller.README.md`. Links from this
  site's QR codes (`?scan=<slug>`, `&edge=1`, `&card=240`) are unchanged.
- **Android "View in AR" on this site is still `<model-viewer>` WebXR** (free placement, draggable). A locked own-WebXR
  session was built and reverted the same day (commits 8c7ea59, c4e654c) at the user's request, and so was a "Steady AR on
  the floor" hand-off button in the scan app. Nothing here links the two apps beyond `?ar=1`.
- **Faceted Head (`shah-faceted-head`) is hidden** with the new `hidden: true` flag in `lib/sculptures.ts` (kept in the
  file, model and thumbnail untouched; `sculptures` is the shown list, `allSculptures` is all; see
  [adding-artworks.md](adding-artworks.md)). Its `/artworks/` page and `/api/scan/` feed return 404.
- Deploy: `ayan/main` (ayanalimevv/dft-sculpture) is what Vercel on Ayan's account builds. `origin/main`
  (amit-gigawave/dumbfound) has diverged (52 commits we lack, 65 ours it lacks) and its deploys have been failing since
  2026-11-25 (see the README to-do); it was deliberately not merged.
