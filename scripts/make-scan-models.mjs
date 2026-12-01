// Builds the lighter copies the 8th Wall scan app shows: public/scan/<slug>.glb
// for every work with an AR copy (run `npm run ar-models` first).
//
//   npm run scan-models            all works
//   npm run scan-models -- <slug>  one work
//
// The scan app runs camera tracking in the phone's browser, which leaves little
// time per frame for drawing: on 2026-11-30 the user's phone drew 19-40 fps and
// asked for more. Some AR copies carry 0.8-3.2 million triangles, so each scan
// copy is the AR copy (same size in metres, base on the floor, facing, 1024 px
// textures) with its mesh simplified to at most SCAN_TRIS triangles. Copies
// already under the cap are written unchanged. The website's "View in AR" keeps
// using the full AR copy.
import { existsSync, mkdirSync, copyFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { compactPrimitive, draco, getBounds, weld } from "@gltf-transform/functions";
import draco3d from "draco3dgltf";
import { MeshoptSimplifier } from "meshoptimizer";

const { sculptures } = await import(pathToFileURL(resolve("lib/sculptures.ts")).href);

/** Most triangles in a scan copy (all meshes together). */
const SCAN_TRIS = 100_000;

const wanted = process.argv.slice(2);
const works = sculptures.filter((w) => w.modelUrl && (!wanted.length || wanted.includes(w.slug)));
if (wanted.length && !works.length) {
  console.error(`No work with a 3D model called "${wanted.join(", ")}" in lib/sculptures.ts.`);
  process.exit(1);
}

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  "draco3d.decoder": await draco3d.createDecoderModule(),
  "draco3d.encoder": await draco3d.createEncoderModule(),
});
await MeshoptSimplifier.ready;

const triangles = (doc) => {
  let n = 0;
  for (const m of doc.getRoot().listMeshes())
    for (const p of m.listPrimitives()) {
      const i = p.getIndices();
      n += (i ? i.getCount() : p.getAttribute("POSITION").getCount()) / 3;
    }
  return Math.round(n);
};
/** Simplifies one primitive to about `ratio` of its triangles, across texture seams. */
const simplifyPrim = (prim, ratio) => {
  const indices = prim.getIndices();
  const pos = prim.getAttribute("POSITION");
  if (!indices || !pos) return;
  const n = pos.getCount();
  const positions = new Float32Array(n * 3);
  const v = [];
  for (let i = 0; i < n; i++) positions.set(pos.getElement(i, v), i * 3);
  const extra = [
    ["NORMAL", 3, 0.5],
    ["TEXCOORD_0", 2, 6],
  ].filter(([k]) => prim.getAttribute(k));
  const stride = extra.reduce((a, [, c]) => a + c, 0);
  const attrs = new Float32Array(Math.max(1, n * stride));
  const weights = [];
  let off = 0;
  for (const [k, c, w] of extra) {
    const a = prim.getAttribute(k);
    for (let i = 0; i < n; i++) attrs.set(a.getElement(i, v).slice(0, c), i * stride + off);
    for (let j = 0; j < c; j++) weights.push(w);
    off += c;
  }
  const src = new Uint32Array(indices.getArray());
  const target = Math.max(3, Math.floor((src.length / 3) * ratio) * 3);
  const [dst] = stride
    ? MeshoptSimplifier.simplifyWithAttributes(src, positions, 3, attrs, stride, weights, null, target, 0.05, ["Permissive"])
    : MeshoptSimplifier.simplify(src, positions, 3, target, 0.05, ["Permissive"]);
  indices.setArray(n > 65535 ? dst : new Uint16Array(dst));
  compactPrimitive(prim);
};
const size = (b) => b.max.map((v, i) => v - b.min[i]);

mkdirSync("public/scan", { recursive: true });

for (const work of works) {
  const source = `public/ar/${work.slug}.glb`;
  const out = `public/scan/${work.slug}.glb`;
  if (!existsSync(source)) {
    console.error(`${work.slug}: ${source} not found (run npm run ar-models), skipped.`);
    process.exitCode = 1;
    continue;
  }
  const doc = await io.read(source);
  const before = triangles(doc);
  if (before <= SCAN_TRIS) {
    copyFileSync(source, out);
    console.log(`${out}  ${before} triangles (unchanged)`);
    continue;
  }
  const scene = doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0];
  const b0 = size(getBounds(scene));
  await doc.transform(weld());
  // Scans are cut into thousands of texture islands (2-5 vertex copies per point), and a normal
  // simplifier never collapses across those seams, so it barely reduced them. Permissive mode
  // collapses across seams too, weighing the normals and texture coordinates so the texture
  // stays in place.
  const ratio = SCAN_TRIS / triangles(doc);
  for (const mesh of doc.getRoot().listMeshes())
    for (const prim of mesh.listPrimitives()) simplifyPrim(prim, ratio);
  await doc.transform(draco());
  const after = triangles(doc);
  const b1 = size(getBounds(scene));
  const drift = Math.max(...b0.map((v, i) => Math.abs(b1[i] - v) / Math.max(v, 1e-9)));
  if (drift > 0.02) {
    console.error(`${work.slug}: simplified size differs by ${(drift * 100).toFixed(1)}%, kept the AR copy.`);
    copyFileSync(source, out);
    process.exitCode = 1;
    continue;
  }
  await io.write(out, doc);
  console.log(`${out}  ${before} -> ${after} triangles`);
}
