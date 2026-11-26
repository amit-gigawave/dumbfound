/*
 * Scrambling for the models the site shows (previews and hero models), in the
 * spirit of Sketchfab: the files in the bucket are not valid glTF, so "save
 * as" from the browser's Network tab gives a useless file. The viewers
 * unscramble them in memory (installModelDecoder, called where a GLTFLoader
 * class is imported). scripts/r2-sync.mjs scrambles them before upload.
 *
 * This is obfuscation, not encryption: the key ships in the site's JavaScript,
 * so a determined developer can still extract a model (as with Sketchfab).
 * It stops casual copying. The full-quality masters never reach the browser.
 *
 * File layout: "DFTM" (4 bytes) | version (1) | nonce (11) | body XOR keystream.
 * AR copies are NOT scrambled: phone AR apps (Scene Viewer, Quick Look) read
 * the file themselves. Files without the "DFTM" header load unchanged.
 */

const MAGIC = [0x44, 0x46, 0x54, 0x4d]; // "DFTM"
const VERSION = 1;
const HEADER = 16;
const KEY = [0xae, 0x0a, 0x3b, 0x56, 0xbd, 0x3b, 0x16, 0xc7, 0xfc, 0x02, 0x73, 0x33, 0x86, 0x87, 0xda, 0x25];

/** True when `data` starts with the scrambled-model header. */
export function isScrambled(data: ArrayBuffer | Uint8Array): boolean {
  const b = data instanceof Uint8Array ? data : new Uint8Array(data);
  return b.length >= HEADER && MAGIC.every((m, i) => b[i] === m) && b[4] === VERSION;
}

/** xorshift128 keystream seeded from KEY and the file's nonce; XORs `body` in place. */
function xorInPlace(body: Uint8Array, nonce: Uint8Array) {
  const seed = new Uint32Array(4);
  const sb = new Uint8Array(seed.buffer);
  for (let i = 0; i < 16; i++) sb[i] = KEY[i] ^ (i < nonce.length ? nonce[i] : 0x5a);
  let [x, y, z, w] = seed;
  if ((x | y | z | w) === 0) w = 1;
  const next = () => {
    const t = x ^ (x << 11);
    x = y;
    y = z;
    z = w;
    w = (w ^ (w >>> 19) ^ (t ^ (t >>> 8))) >>> 0;
    return w;
  };
  for (let i = 0; i < 16; i++) next(); // warm up
  const words = body.length >>> 2;
  const view = new DataView(body.buffer, body.byteOffset, body.byteLength);
  for (let i = 0; i < words; i++) view.setUint32(i * 4, view.getUint32(i * 4, true) ^ next(), true);
  const tail = next();
  for (let i = words * 4, k = 0; i < body.length; i++, k += 8) body[i] ^= (tail >>> k) & 0xff;
}

/** Scrambles a GLB. `nonce` (11 bytes) should differ per file; derive it from the content. */
export function scramble(plain: Uint8Array, nonce: Uint8Array): Uint8Array {
  if (nonce.length !== HEADER - 5) throw new RangeError("nonce must be 11 bytes");
  const out = new Uint8Array(HEADER + plain.length);
  out.set(MAGIC, 0);
  out[4] = VERSION;
  out.set(nonce, 5);
  out.set(plain, HEADER);
  xorInPlace(out.subarray(HEADER), nonce);
  return out;
}

/** The original GLB bytes of a scrambled file. */
export function unscramble(data: ArrayBuffer): ArrayBuffer {
  const src = new Uint8Array(data);
  const body = src.slice(HEADER);
  xorInPlace(body, src.subarray(5, HEADER));
  return body.buffer;
}

type ParseFn = (data: unknown, ...rest: unknown[]) => unknown;

/**
 * Makes a GLTFLoader class (three's or three-stdlib's, which drei's useGLTF
 * uses) unscramble files before parsing them. Safe to call more than once.
 */
export function installModelDecoder(Loader: { prototype: object }) {
  const proto = Loader.prototype as { parse: ParseFn; __dftmDecoder?: true };
  if (proto.__dftmDecoder) return;
  const parse = proto.parse;
  proto.parse = function (this: unknown, data: unknown, ...rest: unknown[]) {
    if (data instanceof ArrayBuffer && isScrambled(data)) data = unscramble(data);
    return parse.call(this, data, ...rest);
  };
  proto.__dftmDecoder = true;
}
