"use client";

import Link from "next/link";
import Image from "next/image";
import dynamic from "next/dynamic";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { previewModelUrl, type Sculpture } from "@/lib/sculptures";
import { getArtist } from "@/lib/artists";
import { Rotate3d } from "lucide-react";
import { FIT_CARD, preloadModel, warm3D } from "../three/modelLoader";
import { registerAmbient } from "./ambientTurn";
import { registerNear } from "./nearCursor";
import { tilt, untilt } from "./tilt";
import { cardsIn3D } from "./deviceTier";

/** The device check never changes during a visit; the server always says no. */
const noSubscribe = () => () => {};
const no3D = () => false;
import ScaleMark from "./ScaleMark";

const TilePreview = dynamic(() => import("../three/TilePreview"), {
  ssr: false,
});
import type { TurnHandle } from "../three/TilePreview";

/**
 * The one card a drag has brought up in 3D on a touch screen. Dragging
 * another card puts the previous one back to its photo, so a phone never
 * draws more than one card model.
 */
let draggedCard: (() => void) | null = null;
/** Sideways movement (px) before a press on a card counts as a turn. */
const DRAG_SLOP = 8;
/** After letting go, how long before a hovered card starts turning by itself again. */
const RESUME_SPIN_MS = 1500;

/**
 * How long the pointer rests on a tile before the 3D view mounts (the model
 * itself starts downloading at once). Previews share one renderer, so starting
 * one is cheap; this only skips tiles the cursor merely passes over.
 */
const HOVER_DELAY = 60;
/** Once loaded: pause before the work starts turning. */
const TURN_AFTER = 0;

/**
 * Catalogue tile: the work framed on a plate, captioned
 * ARTIST / Title / year · medium. Used on the home page, the artworks grid and
 * artist pages (where the artist line is hidden).
 *
 * `showcase` (the artworks grid, featured works) adds hover motion: the plate
 * leans toward the cursor, a hint pill slides up, and works with a 3D model
 * load (with a progress bar), then turn in the round like a Sketchfab preview
 * once the bar completes. `ambient` (the artworks grid) also lets a random one
 * or two visible works start turning on their own for a few seconds.
 * `quiet` (home page) keeps the turning but drops the lean and the hint pill.
 *
 * `variant="label"` (being tried at /lab/cards) captions the work like a
 * museum wall label (artist and birth year; title, year; medium, edition;
 * size), draws a height line on the plate, and marks 3D works with a badge
 * that is always visible, since phones never hover.
 */
const ArtworkTile = ({
  work,
  showArtist = true,
  priority = false,
  showcase = false,
  ambient = false,
  backdrop = false,
  quiet = false,
  sizes = "(min-width: 1024px) 33vw, 50vw",
  variant = "catalogue",
  plateExtra,
  caption,
  badge = false,
}: {
  work: Sculpture;
  showArtist?: boolean;
  priority?: boolean;
  showcase?: boolean;
  ambient?: boolean;
  /** Studio-light plate with a floor shadow, for tiles on a tinted section. */
  backdrop?: boolean;
  /** No lean toward the cursor and no hint pill; works still turn. */
  quiet?: boolean;
  sizes?: string;
  variant?: "catalogue" | "label";
  /** Lab: extra layer drawn on the plate (z-10 above the photo, -z-10 below). */
  plateExtra?: (state: { active: boolean; ready: boolean }) => ReactNode;
  /** Lab: replaces the caption under the plate. */
  caption?: ReactNode;
  /** Shows the always-visible 3D badge without the label variant. */
  badge?: boolean;
}) => {
  const label = variant === "label";
  const artist = getArtist(work.artistSlug);
  // 3D on the card (hover preview, ambient turns, prefetch) only where the
  // device can afford it (see deviceTier); elsewhere the card is its photo.
  // Read after hydration, so server and browser render the same HTML.
  const can3D = useSyncExternalStore(noSubscribe, cardsIn3D, no3D);
  // The card turns a light copy of the model (same shape, smaller textures).
  const modelUrl = showcase && can3D ? previewModelUrl(work) : undefined;
  // Dragging a card sideways turns its work in 3D on every device, phones
  // included: the visitor asked for it, so the download is worth it there.
  const dragUrl = showcase ? previewModelUrl(work) : undefined;
  const plateRef = useRef<HTMLDivElement>(null);

  const [hovering, setHovering] = useState(false);
  const [turning, setTurning] = useState(false); // hover delay has passed
  const [ambientOn, setAmbientOn] = useState(false); // turning on its own
  const [ready, setReady] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const hoverRef = useRef(false);
  const turningRef = useRef(false);
  const onReady = useCallback(() => setReady(true), []);
  // Brought up by a drag (stays until the card leaves the screen, the pointer
  // leaves it, or another card is dragged), and held still while dragged.
  const [dragOn, setDragOn] = useState(false);
  const [held, setHeld] = useState(false);
  const dragOnRef = useRef(false);
  const turn = useRef<TurnHandle | null>(null);
  const dragged = useRef(false); // swallows the click that ends a drag
  const resume = useRef<ReturnType<typeof setTimeout>>(undefined);
  const active = turning || ambientOn || dragOn;
  // The visitor asked for 3D (hover or drag) and the model isn't drawn yet.
  const loading = Boolean(dragUrl) && (turning || dragOn) && !ready;

  useEffect(
    () => () => {
      clearTimeout(timer.current);
      clearTimeout(resume.current);
    },
    [],
  );

  // Back to the photo once a dragged card has scrolled away.
  useEffect(() => {
    const el = plateRef.current;
    if (!dragOn || !el) return;
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) drop();
    });
    io.observe(el);
    return () => io.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dragOn]);
  useEffect(() => {
    if (modelUrl) warm3D();
  }, [modelUrl]);

  // On devices that can hover, download the model while the cursor rests
  // near the tile (decoding waits for the hover itself).
  useEffect(() => {
    const el = plateRef.current;
    if (!modelUrl || !el || !matchMedia("(hover: hover)").matches) return;
    return registerNear(el, modelUrl);
  }, [modelUrl]);

  // Enter the ambient draw; when the turn ends, fall back to the photo unless
  // the visitor has since hovered in and taken over.
  useEffect(() => {
    const el = plateRef.current;
    if (!ambient || !modelUrl || !el) return;
    return registerAmbient({
      el,
      url: modelUrl,
      busy: () => hoverRef.current,
      start: () => {
        preloadModel(modelUrl);
        setAmbientOn(true);
      },
      stop: () => {
        setAmbientOn(false);
        if (!turningRef.current && !dragOnRef.current) {
          setReady(false);
          setSpinning(false);
        }
      },
    });
  }, [ambient, modelUrl]);

  // Start turning only after the progress bar has completed.
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => setSpinning(true), TURN_AFTER);
    return () => clearTimeout(t);
  }, [ready]);

  const onEnter = () => {
    if (!modelUrl) return;
    preloadModel(modelUrl);
    hoverRef.current = true;
    setHovering(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      turningRef.current = true;
      setTurning(true);
    }, HOVER_DELAY);
  };
  // A drag's 3D goes back to the photo (unless a hover or ambient turn has it).
  const drop = () => {
    if (draggedCard === drop) draggedCard = null;
    dragOnRef.current = false;
    setDragOn(false);
    setHeld(false);
    if (!turningRef.current) {
      setReady(false);
      setSpinning(false);
    }
  };

  /*
   * Drag sideways on the card to turn the work, as in Spotlight. Up and down
   * still scroll the page (the plate allows only vertical panning), and the
   * click that ends a drag doesn't open the work. The first drag on a card
   * brings its model up; the turn picks up from where the finger is once it
   * has loaded.
   */
  const drag = useRef<{
    id: number;
    x: number;
    y: number;
    turning: boolean;
    from: { x: number; theta: number } | null;
  } | null>(null);
  const onDragDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragUrl || (e.pointerType === "mouse" && e.button !== 0)) return;
    drag.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      turning: false,
      from: null,
    };
  };
  const onDragMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id || !dragUrl) return;
    const dx = e.clientX - d.x;
    if (!d.turning) {
      if (Math.abs(dx) < DRAG_SLOP) return;
      if (Math.abs(e.clientY - d.y) > Math.abs(dx)) {
        drag.current = null; // a scroll: the browser's
        return;
      }
      d.turning = true;
      dragged.current = true;
      e.currentTarget.setPointerCapture?.(e.pointerId);
      clearTimeout(resume.current);
      setHeld(true);
      if (!dragOnRef.current) {
        if (draggedCard && draggedCard !== drop) draggedCard();
        draggedCard = drop;
        preloadModel(dragUrl);
        dragOnRef.current = true;
        setDragOn(true);
      }
    }
    const t = turn.current;
    const theta = t?.angle();
    if (!t || theta == null) return; // still loading
    if (!d.from) d.from = { x: e.clientX, theta };
    // A drag across the whole card turns the work about 300 degrees.
    const w = e.currentTarget.clientWidth || 1;
    t.turnTo(d.from.theta - (2 * Math.PI * (e.clientX - d.from.x)) / (w * 1.2));
  };
  const onDragEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    drag.current = null;
    if (!d.turning) return;
    // A hovered (or ambient) card starts turning by itself again after a pause.
    resume.current = setTimeout(() => setHeld(false), RESUME_SPIN_MS);
    // With a mouse, a drag that ended outside the card lets it go.
    if (e.pointerType === "mouse" && !hoverRef.current && !ambientOn) drop();
  };

  const onLeave = () => {
    if (drag.current?.turning) return; // dragging past the edge: keep turning
    if (dragOnRef.current) drop();
    clearTimeout(timer.current);
    hoverRef.current = false;
    turningRef.current = false;
    setHovering(false);
    setTurning(false);
    // An ambient turn in progress keeps going; otherwise back to the photo.
    if (!ambientOn) {
      setReady(false);
      setSpinning(false);
    }
  };

  return (
    <Link
      href={`/artworks/${work.slug}`}
      className="group grid content-start gap-3.5"
      onPointerEnter={modelUrl ? onEnter : undefined}
      onPointerLeave={modelUrl ? onLeave : undefined}
      onFocus={modelUrl ? () => preloadModel(modelUrl) : undefined}
      // Never pick the card up as a browser drag (that would steal the turn).
      onDragStart={dragUrl ? (e) => e.preventDefault() : undefined}
      onClickCapture={(e) => {
        if (dragged.current) {
          e.preventDefault();
          e.stopPropagation();
          dragged.current = false;
        }
      }}
    >
      <div
        ref={plateRef}
        data-turning={active || undefined}
        onPointerDown={dragUrl ? onDragDown : undefined}
        onPointerMove={(e) => {
          if (dragUrl) onDragMove(e);
          if (showcase && !quiet && e.pointerType === "mouse") tilt(e, 5);
        }}
        onPointerUp={dragUrl ? onDragEnd : undefined}
        onPointerCancel={dragUrl ? onDragEnd : undefined}
        onPointerLeave={showcase && !quiet ? untilt : undefined}
        className={`relative isolate grid aspect-[4/5] touch-pan-y select-none place-items-center overflow-hidden rounded-[14px] border transition-[background-color,transform,box-shadow] duration-500 ease-[cubic-bezier(.3,.7,.3,1)] ${
          backdrop
            ? "border-white/80 bg-[radial-gradient(120%_80%_at_50%_22%,#ffffff_0%,#f6f7f5_45%,#dde2dd_100%)] shadow-[0_18px_34px_-24px_rgba(20,40,28,.45)]"
            : "border-rule bg-plate group-hover:bg-[#e8e8e8]"
        } ${
          showcase
            ? "group-hover:shadow-[0_26px_46px_-30px_rgba(0,0,0,.5)]"
            : ""
        }`}
      >
        {backdrop && (
          // Studio floor: a soft pool of shadow the work stands on.
          <span
            aria-hidden
            className="pointer-events-none absolute inset-x-[18%] bottom-[7%] -z-10 h-[9%] rounded-[50%] bg-[radial-gradient(closest-side,rgba(20,40,28,.22),transparent)]"
          />
        )}
        <Image
          src={work.thumbnail}
          alt={`${work.title}${artist ? ` by ${artist.name}` : ""}`}
          fill
          sizes={sizes}
          priority={priority}
          className={`object-contain p-[6%] transition-[transform,opacity] duration-700 ease-out group-hover:scale-[1.035] ${
            active && ready ? "opacity-0" : "opacity-100"
          }`}
        />
        {active && dragUrl && (
          // Same hover scale as the photo, so the cross-fade lines up exactly.
          <div
            className={`absolute inset-0 scale-[1.035] transition-opacity duration-500 ${
              ready ? "opacity-100" : "opacity-0"
            }`}
          >
            <TilePreview
              url={dragUrl}
              fit={FIT_CARD}
              facing={work.facing}
              look={work.look}
              // A card brought up only by a drag stays where it was left.
              autoRotate={spinning && !held && (turning || ambientOn)}
              onReady={onReady}
              turnRef={turn}
            />
          </div>
        )}
        {label && work.heightCm ? (
          // Scales with the photo on hover, so the line stays on the work.
          <div className="pointer-events-none absolute inset-0 transition-transform duration-700 ease-out group-hover:scale-[1.035]">
            <ScaleMark
              src={work.thumbnail}
              heightCm={work.heightCm}
              hidden={active && ready}
            />
          </div>
        ) : null}
        {plateExtra?.({ active, ready })}
        {(label || badge) && work.modelUrl && (
          <span className="absolute left-3 top-3 z-10 grid size-7 place-items-center rounded-full bg-white/85 text-ink shadow-[0_2px_8px_-4px_rgba(0,0,0,.35)] backdrop-blur-sm">
            <Rotate3d size={14} strokeWidth={1.7} aria-hidden />
            <span className="sr-only">Can be turned in 3D</span>
          </span>
        )}
        {dragUrl && (
          // While the 3D model loads: a spinner in the middle of the plate, so
          // it's clear something is coming (shown after a beat, so a model
          // that is already cached never flashes it).
          <div
            aria-hidden={!loading}
            role={loading ? "status" : undefined}
            className={`pointer-events-none absolute inset-0 z-10 grid place-items-center transition-opacity duration-300 ${
              loading ? "opacity-100 delay-150" : "opacity-0"
            }`}
          >
            <span className="inline-flex items-center gap-2 rounded-full bg-white/92 px-3.5 py-2 text-[12px] text-ink shadow-[0_6px_20px_-8px_rgba(0,0,0,.35)] backdrop-blur-sm">
              <span className="size-4 animate-spin rounded-full border-2 border-accent/25 border-t-accent motion-reduce:animate-none" />
              Loading 3D
            </span>
          </div>
        )}
        {dragUrl && (
          // Hover progress: fills over the hover delay, creeps while the model
          // loads, completes when it starts turning, then fades out.
          <div
            aria-hidden
            className="absolute inset-x-0 bottom-0 h-[3px] bg-rule/60"
            style={{
              opacity: (hovering || dragOn) && !ready ? 1 : 0,
              transition: "opacity 300ms ease 150ms",
            }}
          >
            <div
              className="h-full bg-accent"
              style={
                !hovering && !dragOn
                  ? { width: 0, transition: "none" }
                  : ready
                    ? { width: "100%", transition: "width 200ms ease-out" }
                    : turning || dragOn
                      ? {
                          width: "92%",
                          transition:
                            "width 2500ms cubic-bezier(0.1, 0.6, 0.3, 1)",
                        }
                      : {
                          width: "60%",
                          transition: `width ${HOVER_DELAY}ms linear`,
                        }
              }
            />
          </div>
        )}
        {showcase && !quiet && (
          // Hint that slides up on hover; tracks the 3D preview as it loads.
          <span
            aria-hidden
            className={`pointer-events-none absolute bottom-3.5 left-3.5 z-10 inline-flex translate-y-3 items-center gap-1.5 rounded-full bg-white/90 px-3 py-1.5 ${label ? "text-[12px]" : "text-[10px] uppercase tracking-[0.16em]"} text-ink shadow-[0_4px_14px_-6px_rgba(0,0,0,.3)] backdrop-blur-sm transition-[transform,opacity] duration-500 ease-[cubic-bezier(.3,.7,.3,1)] ${
              // While loading, the spinner in the middle says it instead.
              loading
                ? "opacity-0"
                : dragOn && ready
                  ? "translate-y-0 opacity-100"
                  : "opacity-0 group-hover:translate-y-0 group-hover:opacity-100"
            }`}
          >
            {modelUrl || dragOn ? (
              <>
                <Rotate3d size={12} strokeWidth={1.8} className="text-accent" />
                {ready
                  ? dragOn && !turning
                    ? "Drag to turn"
                    : "Turning in 3D"
                  : "Loading 3D…"}
              </>
            ) : label ? (
              "Open work"
            ) : (
              <>
                View work <span className="text-accent">→</span>
              </>
            )}
          </span>
        )}
      </div>
      {caption !== undefined ? (
        caption
      ) : label ? (
        <WallLabel work={work} artist={showArtist ? artist : undefined} />
      ) : (
      <div className="grid gap-0.5">
        {showArtist && artist && <span className="label">{artist.name}</span>}
        <span className="font-display text-[17px] leading-snug sm:text-[21px] tracking-[0.03em] transition-colors group-hover:text-accent">
          {work.title}
        </span>
        <span className="text-[13px] text-stone">
          {[work.year, work.material].filter(Boolean).join(" · ")}
        </span>
        <span
          aria-hidden
          className="mt-2 block h-px w-0 bg-accent transition-[width] duration-500 ease-out group-hover:w-12"
        />
      </div>
      )}
    </Link>
  );
};

/** "14 × 5 × 6 inches" → "14 × 5 × 6 in". */
const shortSize = (d: string) => d.replace(/\binches\b/g, "in");

/** "3 of 9" → "edition 3 of 9"; "Edition of 9", "AP 1/1" and the like as given. */
const editionText = (e: string) =>
  /^\d/.test(e) ? `edition ${e}` : e.replace(/^Edition\b/, "edition");

/**
 * The caption as a museum wall label, one fact per line, all from the
 * catalogue: artist and birth year; title and year; medium and edition; size.
 */
export const WallLabel = ({
  work,
  artist,
}: {
  work: Sculpture;
  artist?: ReturnType<typeof getArtist>;
}) => {
  const medium = [work.material, work.edition && editionText(work.edition)]
    .filter(Boolean)
    .join(", ");
  return (
    <div className="grid gap-1 text-[13px] leading-snug text-stone">
      {artist && (
        <span className="text-ink">
          {artist.name}
          {artist.born && (
            <span className="ml-1.5 text-stone">{artist.born}</span>
          )}
        </span>
      )}
      <span className="line-clamp-2 font-display text-[17px] leading-snug tracking-[0.02em] text-ink transition-colors group-hover:text-accent sm:text-[20px]">
        {work.title}
        {work.year && (
          <span className="font-sans text-[13px] tracking-normal text-stone">
            , {work.year}
          </span>
        )}
      </span>
      {medium && <span className="line-clamp-1 sm:line-clamp-2">{medium}</span>}
      {work.dimensions && (
        <span className="tabular-nums">{shortSize(work.dimensions)}</span>
      )}
    </div>
  );
};

export default ArtworkTile;
