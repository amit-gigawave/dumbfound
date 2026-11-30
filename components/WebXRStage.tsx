"use client";
/* eslint-disable @typescript-eslint/no-explicit-any -- the WebXR types are not in this project's TypeScript lib */

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { DRACO_PATH } from "./three/modelLoader";

/**
 * In-browser AR for Android: our own WebXR session (ARCore underneath) drawn
 * with three.js.
 *
 * It used to be Google's <model-viewer>, which lets the visitor drag, twist
 * and resize the work after placing it and gives no way to switch that off.
 * Here the work is placed ONCE, where the visitor taps the floor ring, at its
 * real size and turned to face them, and from then on nothing can move it:
 * the touch handlers are not there. Its position is held by a WebXR anchor
 * when the phone supports them, so ARCore's own corrections carry it with the
 * floor. "Place again" and "Exit" are the only controls.
 *
 * Scene Viewer, Google's AR app, stays the fallback for phones without WebXR.
 */

/** Whether this browser can run an AR session in the page itself. */
export const webXRSupported = async () => {
  try {
    const xr = (navigator as Navigator & {
      xr?: { isSessionSupported: (mode: string) => Promise<boolean> };
    }).xr;
    return !!(await xr?.isSessionSupported("immersive-ar"));
  } catch {
    return false;
  }
};

export interface WebXRStageHandle {
  /**
   * Start AR. Call it straight from a tap. Returns false when the stage isn't
   * ready yet, so the caller can fall back to Scene Viewer.
   */
  launch: () => boolean;
}

type Phase = "idle" | "searching" | "ready" | "placed";

/** Seconds of searching with no floor found before we say what helps. */
const HINT_AFTER = 8;

type Assets = {
  THREE: typeof import("three");
  RoomEnvironment: any;
  model: import("three").Group;
};

type Run = { end: () => void; again: () => void };

const WebXRStage = forwardRef<
  WebXRStageHandle,
  {
    src: string;
    title: string;
    /** AR began (e.g. close the "Place it in my room" prompt). */
    onStart: () => void;
    onFail: () => void;
  }
>(function WebXRStage({ src, title, onStart, onFail }, ref) {
  const [overlay, setOverlay] = useState<HTMLDivElement | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [lost, setLost] = useState(false);
  const [struggling, setStruggling] = useState(false);
  const [showPlaced, setShowPlaced] = useState(false);
  const assets = useRef<Assets | null>(null);
  const run = useRef<Run | null>(null);
  const onFailRef = useRef(onFail);
  const onStartRef = useRef(onStart);
  useEffect(() => {
    onFailRef.current = onFail;
    onStartRef.current = onStart;
  }, [onFail, onStart]);

  // The element WebXR shows over the camera (dom-overlay).
  useEffect(() => {
    const el = document.createElement("div");
    el.className = "webxr-overlay";
    document.body.appendChild(el);
    // Taps on our buttons must not count as "place it here".
    const block = (e: Event) => {
      if ((e.target as HTMLElement | null)?.closest?.("button")) e.preventDefault();
    };
    el.addEventListener("beforexrselect", block);
    setOverlay(el);
    return () => {
      el.removeEventListener("beforexrselect", block);
      el.remove();
    };
  }, []);

  // Load three.js and the work ahead of the tap, so AR can start at once
  // (browsers only allow it right after a tap).
  useEffect(() => {
    let cancelled = false;
    assets.current = null;
    (async () => {
      const [THREE, { GLTFLoader }, { DRACOLoader }, { RoomEnvironment }] =
        await Promise.all([
          import("three"),
          import("three/examples/jsm/loaders/GLTFLoader.js"),
          import("three/examples/jsm/loaders/DRACOLoader.js"),
          import("three/examples/jsm/environments/RoomEnvironment.js"),
        ]);
      const draco = new DRACOLoader().setDecoderPath(DRACO_PATH);
      const loader = new GLTFLoader().setDRACOLoader(draco);
      const gltf = await loader.loadAsync(src);
      draco.dispose();
      if (cancelled) return;
      assets.current = { THREE, RoomEnvironment, model: gltf.scene };
    })().catch(() => {});
    return () => {
      cancelled = true;
      run.current?.end();
    };
  }, [src]);

  // Still no floor after a while: say what helps.
  useEffect(() => {
    if (phase !== "searching") return;
    const t = setTimeout(() => setStruggling(true), HINT_AFTER * 1000);
    return () => clearTimeout(t);
  }, [phase]);

  // The placed note fades after a moment.
  useEffect(() => {
    if (!showPlaced) return;
    const t = setTimeout(() => setShowPlaced(false), 4000);
    return () => clearTimeout(t);
  }, [showPlaced]);

  const begin = async (session: any, a: Assets) => {
    const { THREE, RoomEnvironment, model } = a;
    const canvas = document.createElement("canvas");
    const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
    renderer.xr.enabled = true;
    renderer.xr.setReferenceSpaceType("local");
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    await renderer.xr.setSession(session);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    const sun = new THREE.DirectionalLight(0xffffff, 1.2);
    sun.position.set(1, 2.5, 1.5);
    scene.add(sun);

    // The work stands in a group so the soft contact shadow turns with it.
    const stand = new THREE.Group();
    stand.visible = false;
    stand.add(model);
    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    const shadowCanvas = document.createElement("canvas");
    shadowCanvas.width = shadowCanvas.height = 128;
    const sctx = shadowCanvas.getContext("2d")!;
    const grad = sctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, "rgba(0,0,0,0.45)");
    grad.addColorStop(1, "rgba(0,0,0,0)");
    sctx.fillStyle = grad;
    sctx.fillRect(0, 0, 128, 128);
    const shadowTex = new THREE.CanvasTexture(shadowCanvas);
    const footprint = Math.max(size.x, size.z, 0.1) * 1.5;
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(footprint, footprint).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }),
    );
    shadow.position.y = 0.002;
    stand.add(shadow);
    scene.add(stand);

    const reticle = new THREE.Mesh(
      new THREE.RingGeometry(0.12, 0.15, 40).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
    );
    reticle.matrixAutoUpdate = false;
    reticle.visible = false;
    scene.add(reticle);

    const camera = new THREE.PerspectiveCamera();
    const viewerSpace = await session.requestReferenceSpace("viewer");
    let hitSource: any = await session.requestHitTestSource({ space: viewerSpace });
    let lastHit: any = null;
    let anchor: any = null;
    let placed = false;
    let isReady = false;
    let isLost = false;
    let ended = false;

    const finish = () => {
      if (ended) return;
      ended = true;
      renderer.setAnimationLoop(null);
      try { hitSource?.cancel(); } catch { /* already gone */ }
      try { anchor?.delete(); } catch { /* already gone */ }
      stand.remove(model);
      scene.remove(stand);
      shadow.geometry.dispose();
      (shadow.material as import("three").Material).dispose();
      shadowTex.dispose();
      envTex.dispose();
      pmrem.dispose();
      renderer.dispose();
      run.current = null;
      setPhase("idle");
      setLost(false);
      setStruggling(false);
      setShowPlaced(false);
    };
    session.addEventListener("end", finish);

    // The one and only placement: a tap while the floor ring is showing.
    session.addEventListener("select", () => {
      if (placed || !reticle.visible || !lastHit) return;
      const pos = new THREE.Vector3().setFromMatrixPosition(reticle.matrix);
      const cam = new THREE.Vector3().setFromMatrixPosition(
        renderer.xr.getCamera().matrixWorld,
      );
      stand.position.copy(pos);
      stand.rotation.set(0, Math.atan2(cam.x - pos.x, cam.z - pos.z), 0);
      stand.visible = true;
      reticle.visible = false;
      placed = true;
      // Hold the spot with an anchor where the phone offers them: ARCore then
      // carries it along as it refines its map of the floor.
      Promise.resolve(lastHit.createAnchor?.())
        .then((an: any) => { if (an) anchor = an; })
        .catch(() => {});
      try { hitSource?.cancel(); } catch { /* already gone */ }
      hitSource = null;
      setPhase("placed");
      setShowPlaced(true);
    });

    renderer.setAnimationLoop((_t: number, frame: any) => {
      if (frame) {
        const space = renderer.xr.getReferenceSpace();
        const vp = space && frame.getViewerPose(space);
        const nowLost = !!(vp && vp.emulatedPosition);
        if (nowLost !== isLost) {
          isLost = nowLost;
          setLost(nowLost);
        }
        if (!placed && hitSource && space) {
          const hits = frame.getHitTestResults(hitSource);
          const pose = hits.length ? hits[0].getPose(space) : null;
          if (pose) {
            lastHit = hits[0];
            reticle.visible = true;
            reticle.matrix.fromArray(pose.transform.matrix);
            if (!isReady) {
              isReady = true;
              setPhase("ready");
            }
          } else {
            lastHit = null;
            reticle.visible = false;
          }
        }
        if (placed && anchor && space) {
          const ap = frame.getPose(anchor.anchorSpace, space);
          if (ap) {
            const p = ap.transform.position;
            stand.position.set(p.x, p.y, p.z);   // the spot only; the turn never changes
          }
        }
      }
      renderer.render(scene, camera);
    });

    run.current = {
      end: () => { try { session.end(); } catch { finish(); } },
      again: () => {
        if (!placed) return;
        try { anchor?.delete(); } catch { /* already gone */ }
        anchor = null;
        placed = false;
        isReady = false;
        stand.visible = false;
        setPhase("searching");
        setShowPlaced(false);
        session
          .requestHitTestSource({ space: viewerSpace })
          .then((s: any) => { hitSource = s; })
          .catch(() => {});
      },
    };
    onStartRef.current();
    setPhase("searching");
    setLost(false);
    setStruggling(false);
  };

  useImperativeHandle(
    ref,
    () => ({
      launch: () => {
        const a = assets.current;
        const xr = (navigator as any).xr;
        if (!a || !xr || run.current || !overlay) return false;
        // Called in the same tap as the click, as WebXR requires.
        xr.requestSession("immersive-ar", {
          requiredFeatures: ["hit-test"],
          optionalFeatures: ["dom-overlay", "anchors"],
          domOverlay: { root: overlay },
        })
          .then((session: any) =>
            begin(session, a).catch((err: unknown) => {
              console.error(err);
              try { session.end(); } catch { /* already ended */ }
              onFailRef.current();
            }),
          )
          .catch(() => onFailRef.current());
        return true;
      },
    }),
    // begin only uses refs and state setters
    [overlay],
  );

  const active = phase !== "idle";
  const message = lost
    ? "Can't see the room. Check the camera isn't covered and the room is lit, then move your phone slowly."
    : phase === "searching"
      ? struggling
        ? "Still looking for the floor. Try a well-lit floor with some pattern or texture; plain, dark or shiny surfaces are hard to detect."
        : "Point your phone at the floor and move it slowly from side to side."
      : phase === "ready"
        ? `Tap to place ${title} here. Once placed it stays fixed.`
        : phase === "placed" && showPlaced
          ? `${title} is fixed in place. Walk around it to look.`
          : null;

  return overlay
    ? createPortal(
        <>
          <style>{`
            .webxr-overlay {
              position: fixed; inset: 0; z-index: 300;
              opacity: ${active ? 1 : 0};
              pointer-events: none;
            }
            .webxr-overlay button { pointer-events: auto; }
          `}</style>
          {active && (
            <div className="absolute right-4 top-[max(16px,env(safe-area-inset-top))] flex gap-2">
              {phase === "placed" && (
                <button
                  type="button"
                  onClick={() => run.current?.again()}
                  className="rounded-full bg-black/70 px-4 py-2 text-[13px] text-white backdrop-blur-md"
                >
                  Place again
                </button>
              )}
              <button
                type="button"
                onClick={() => run.current?.end()}
                className="rounded-full bg-black/70 px-4 py-2 text-[13px] text-white backdrop-blur-md"
              >
                Exit
              </button>
            </div>
          )}
          {message && (
            <div
              role="status"
              aria-live="polite"
              className="pointer-events-none absolute inset-x-4 bottom-[max(24px,env(safe-area-inset-bottom))] mx-auto max-w-sm rounded-2xl bg-black/70 px-5 py-4 text-center text-[15px] leading-snug text-white backdrop-blur-md"
            >
              {message}
            </div>
          )}
        </>,
        overlay,
      )
    : null;
});

export default WebXRStage;
