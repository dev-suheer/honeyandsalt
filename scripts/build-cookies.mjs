// Bakes the five cookies from assets/cookie into public/models:
//   cookies.glb                 five cookies with modelled toppings (geometry only)
//   dough-{1k,2k}-*.webp        one golden dough texture set, shared by all five
//   dough-detail.webp           close-up crumb, tiled: RG slope, B shade and sugar
//   caramel-profile.bin         smoothed outline that the live caramel flows over
// Run from web/:  node scripts/build-cookies.mjs [--geometry]
import fs from "node:fs";
import sharp from "sharp";
import * as THREE from "three";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";
import { Document, NodeIO } from "@gltf-transform/core";
import { EXTMeshoptCompression, KHRMeshQuantization } from "@gltf-transform/extensions";
import { meshopt, weld } from "@gltf-transform/functions";
import { MeshoptEncoder } from "meshoptimizer";

const SRC = decodeURIComponent(new URL("../../assets/cookie/", import.meta.url).pathname);
const OUT = decodeURIComponent(new URL("../public/models/", import.meta.url).pathname);
const V3 = THREE.Vector3;
const TAU = Math.PI * 2;
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (v, a, b) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const kb = (n) => (n / 1024).toFixed(0) + " KB";
const seeded = (s) => () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);

// ---------- smooth 3D noise, about -1 to 1 ----------
const hash = (x, y, z) => { let h = (x * 374761393 + y * 668265263 + z * 1274126177) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 2147483648 - 1; };
function noise(x, y, z) {
  const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const f = [x - i, y - j, z - k].map((t) => t * t * t * (t * (t * 6 - 15) + 10));
  let v = 0;
  for (let c = 0; c < 8; c++) {
    const [a, b, d] = [c & 1, (c >> 1) & 1, c >> 2];
    v += hash(i + a, j + b, k + d) * (a ? f[0] : 1 - f[0]) * (b ? f[1] : 1 - f[1]) * (d ? f[2] : 1 - f[2]);
  }
  return v;
}

// ---------- textures ----------
async function textures() {
  const N = 2048;
  const raw = (f, ch) => { let s = sharp(SRC + f).resize(N, N, { fit: "fill" }).removeAlpha(); if (ch === 1) s = s.greyscale(); return s.raw().toBuffer(); };
  const [col, nor, occ] = await Promise.all([raw("cookie1_col_4k.png", 3), raw("cookie1_normal_4k.png", 3), raw("cookie1xN_occlusion.png", 1)]);
  const size = N * N;
  const lum = new Float32Array(size), bad = Buffer.alloc(size), empty = Buffer.alloc(size);
  for (let i = 0; i < size; i++) {
    const [r, g, b] = [col[i * 3], col[i * 3 + 1], col[i * 3 + 2]];
    lum[i] = r * 0.3 + g * 0.59 + b * 0.11;
    const outside = r + g + b < 14;
    empty[i] = outside ? 255 : 0;
    // chocolate is dark and hardly orange; pale nuts are bright and hardly orange
    bad[i] = outside || lum[i] < 72 || (r - b < 34 && lum[i] < 120) || (lum[i] > 176 && r - b < 70) ? 255 : 0;
  }
  const blur = async (buf, sigma, ch = 1) => sharp(buf, { raw: { width: N, height: N, channels: ch } }).blur(sigma).raw().toBuffer().then((o) => { const c = o.length / size; return c === ch ? o : Buffer.from(Array.from({ length: size * ch }, (_, i) => o[Math.floor(i / ch) * c + (i % ch)])); });
  const near = await blur(bad, 5);
  const mask = Buffer.alloc(size);
  for (let i = 0; i < size; i++) mask[i] = near[i] > 40 ? 255 : 0;
  // wide average of clean dough only
  const wide = async (sigma) => {
    const pm = Buffer.alloc(size * 3), wt = Buffer.alloc(size);
    for (let i = 0; i < size; i++) if (!mask[i]) { wt[i] = 255; pm[i * 3] = col[i * 3]; pm[i * 3 + 1] = col[i * 3 + 1]; pm[i * 3 + 2] = col[i * 3 + 2]; }
    const [a, b] = await Promise.all([blur(pm, sigma, 3), blur(wt, sigma)]);
    return { a, b };
  };
  const [w1, w2] = await Promise.all([wide(22), wide(120)]);
  const base = new Float32Array(size * 3);
  for (let i = 0; i < size; i++) for (let c = 0; c < 3; c++) {
    const t = clamp((w1.b[i] - 14) / 60);
    const far = w2.b[i] > 3 ? (w2.a[i * 3 + c] * 255) / w2.b[i] : [186, 128, 78][c];
    const close = w1.b[i] > 6 ? (w1.a[i * 3 + c] * 255) / w1.b[i] : far;
    base[i * 3 + c] = lerp(far, close, t);
  }
  // fill holes with grain borrowed from clean dough elsewhere
  const shifts = [[140, 60], [-150, 90], [90, -170], [-210, -120], [260, 30], [-60, 240], [320, -90], [-330, 40]].map(([x, y]) => y * N + x);
  const L = new Float32Array(size), detail = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    let j = i;
    if (mask[i]) for (const s of shifts) { const k = i + s; if (k > 0 && k < size && !mask[k]) { j = k; break; } }
    const lb = base[j * 3] * 0.3 + base[j * 3 + 1] * 0.59 + base[j * 3 + 2] * 0.11;
    detail[i] = mask[j] ? 0 : clamp(lum[j] - lb, -46, 40);
    L[i] = base[i * 3] * 0.3 + base[i * 3 + 1] * 0.59 + base[i * 3 + 2] * 0.11 + detail[i] * 0.9;
  }
  // grade: dry beige becomes butter and brown sugar
  const ramp = [[30, 122, 74, 34], [90, 172, 116, 60], [125, 205, 150, 86], [155, 224, 176, 108], [190, 238, 200, 136], [235, 250, 226, 176]];
  const grade = (l) => { let k = 0; while (k < ramp.length - 2 && l > ramp[k + 1][0]) k++; const t = clamp((l - ramp[k][0]) / (ramp[k + 1][0] - ramp[k][0])); return [1, 2, 3].map((c) => lerp(ramp[k][c], ramp[k + 1][c], t)); };
  const outC = Buffer.alloc(size * 3), outN = Buffer.alloc(size * 3), outR = Buffer.alloc(size * 3);
  const grain = new Float32Array(size);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) grain[y * N + x] = noise(x / 7, y / 4.3, 3) * 0.6 + noise(x / 15, y / 9, 9) * 0.8 + noise(x / 3.4, y / 2.1, 5) * 0.28;
  for (let i = 0; i < size; i++) {
    const g = grade(L[i] + grain[i] * 7);
    for (let c = 0; c < 3; c++) outC[i * 3 + c] = clamp(lerp(g[c], base[i * 3 + c] + detail[i], 0.16), 0, 255);
    const x = i % N;
    const gx = (grain[x < N - 2 ? i + 2 : i] - grain[x > 1 ? i - 2 : i]) * 0.16;
    const gy = (grain[i < size - 2 * N ? i + 2 * N : i] - grain[i >= 2 * N ? i - 2 * N : i]) * 0.16;
    const keep = 1 - (mask[i] / 255) * 0.6; // flatten the old chips
    const nx = (nor[i * 3] / 127.5 - 1) * keep - gx, ny = (nor[i * 3 + 1] / 127.5 - 1) * keep + gy, nz = 1;
    const l = Math.hypot(nx, ny, nz);
    outN[i * 3] = (nx / l + 1) * 127.5; outN[i * 3 + 1] = (ny / l + 1) * 127.5; outN[i * 3 + 2] = (nz / l + 1) * 127.5;
    outR[i * 3] = lerp(occ[i], 235, (mask[i] / 255) * 0.7);
    outR[i * 3 + 1] = clamp(150 - grain[i] * 26 - detail[i] * 0.5, 84, 220); // moist, never dusty
  }
  const img = (b) => sharp(b, { raw: { width: N, height: N, channels: 3 } });
  const jobs = [];
  for (const [tag, s] of [["2k", 2048], ["1k", 1024]]) {
    jobs.push(img(outC).resize(s, s).webp({ quality: 82, effort: 5 }).toFile(`${OUT}dough-${tag}-color.webp`));
    jobs.push(img(outN).resize(s, s).webp({ quality: 80, effort: 5, smartSubsample: true }).toFile(`${OUT}dough-${tag}-normal.webp`));
    jobs.push(img(outR).resize(s === 2048 ? 1024 : 512).webp({ quality: 74, effort: 5 }).toFile(`${OUT}dough-${tag}-orm.webp`));
  }
  console.log("textures", (await Promise.all(jobs)).map((r) => kb(r.size)).join(", "));
}
/** Crumbs, hairline cracks, pores and sugar for the moment the cookie fills the lens. Tiles. */
async function detail() {
  const N = 1024, size = N * N;
  // distance to the nearest and second nearest point, and which point it was
  const cells = (x, y, n, seed) => {
    const [u, v] = [(x / N) * n, (y / N) * n], [i, j] = [Math.floor(u), Math.floor(v)];
    let [a, b, id] = [9, 9, 0];
    for (let q = -1; q < 2; q++) for (let p = -1; p < 2; p++) {
      const [ci, cj] = [(i + p + n) % n, (j + q + n) % n];
      const d = Math.hypot(i + p + 0.5 + hash(ci, cj, seed) * 0.46 - u, j + q + 0.5 + hash(ci, cj, seed + 9) * 0.46 - v);
      if (d < a) { b = a; a = d; id = hash(ci, cj, seed + 5); } else if (d < b) b = d;
    }
    return [a, b, id];
  };
  const wave = (x, y, n, seed) => { // tiling soft noise
    const [u, v] = [(x / N) * n, (y / N) * n], [i, j] = [Math.floor(u), Math.floor(v)], [p, q] = [u - i, v - j].map((t) => t * t * (3 - 2 * t));
    const h = (a, b) => hash((i + a) % n, (j + b) % n, seed);
    return lerp(lerp(h(0, 0), h(1, 0), p), lerp(h(0, 1), h(1, 1), p), q);
  };
  const H = new Float32Array(size), shade = new Float32Array(size), sweet = new Float32Array(size);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const X = (x + wave(x, y, 12, 1) * 7 + wave(x, y, 70, 2) * 5 + N) % N, Y = (y + wave(x, y, 12, 3) * 7 + wave(x, y, 70, 4) * 5 + N) % N;
    // Crumbs of three sizes, heaped rather than laid out
    let [h, tone] = [wave(x, y, 7, 6) * 0.16, 0];
    for (const [n, amp, seed] of [[22, 0.4, 20], [47, 0.36, 30], [96, 0.22, 40]]) { const [a, , id] = cells(X, Y, n, seed), dome = Math.sqrt(Math.max(0, 1 - a * a * 2.5)); h += dome * amp * (0.65 + id * 0.6); tone += (id * 0.1 + (dome - 0.7) * 0.34) * (amp / 0.34); }
    const [c1, c2] = cells(X, Y, 5, 50), crack = Math.exp(-(((c2 - c1) / (0.03 + 0.024 * wave(x, y, 9, 11))) ** 2)) * smooth(wave(x, y, 4, 7), -0.05, 0.4);
    const [p1, , pid] = cells(X, Y, 26, 70), pore = pid > 0.6 ? smooth(p1, 0.34, 0.1) : 0;
    h -= crack * 0.5 + pore * 0.35;
    const [s1, , sid] = cells(x, y, 40, 80), sugar = sid > 0.78 ? smooth(s1, 0.2, 0.13) : 0;
    const i = y * N + x;
    H[i] = h + sugar * 0.25;
    shade[i] = clamp(0.62 + tone * 0.62 + wave(x, y, 6, 12) * 0.1 - crack * 0.4 - pore * 0.26);
    sweet[i] = sugar;
  }
  const out = Buffer.alloc(size * 3);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, at = (a, b) => H[((y + b + N) % N) * N + ((x + a + N) % N)];
    out[i * 3] = clamp(0.5 + (at(1, 0) - at(-1, 0)) * 1.1) * 255; // slope, both ways
    out[i * 3 + 1] = clamp(0.5 + (at(0, 1) - at(0, -1)) * 1.1) * 255;
    out[i * 3 + 2] = lerp(shade[i] * 0.8, 1, sweet[i]) * 255; // shade below 0.8, sugar above
  }
  const r = await sharp(out, { raw: { width: N, height: N, channels: 3 } }).webp({ quality: 80, effort: 5, smartSubsample: true }).toFile(OUT + "dough-detail.webp");
  console.log("detail", kb(r.size));
}
const texturing = process.argv.includes("--geometry") ? Promise.resolve() : process.argv.includes("--detail") ? detail() : Promise.all([textures(), detail()]);

// ---------- the scan: radius 1, top facing +Z, split once for finer shape ----------
const file = fs.readFileSync(SRC + "cookie1.fbx");
const fbx = new FBXLoader().parse(file.buffer.slice(file.byteOffset, file.byteOffset + file.length), "");
fbx.updateMatrixWorld(true);
let scan;
fbx.traverse((o) => { if (o.isMesh) scan = o; });
const geo = scan.geometry.clone().applyMatrix4(scan.matrixWorld).rotateX(Math.PI / 2);
geo.computeBoundingBox();
{ const c = geo.boundingBox.getCenter(new V3()), s = geo.boundingBox.getSize(new V3()); geo.translate(-c.x, -c.y, -c.z); const k = 2 / Math.max(s.x, s.y); geo.scale(k, k, k); }
const BASE = (() => { // corners: { p, uv, id }, id shared by corners at the same spot
  const ids = new Map(), points = [], uvs = [], corner = [];
  const idOf = (p) => { const k = p.map((v) => Math.round(v * 2e4)).join(); if (!ids.has(k)) { ids.set(k, points.length); points.push(p); } return ids.get(k); };
  const P = geo.attributes.position, U = geo.attributes.uv;
  const get = (i) => ({ p: [P.getX(i), P.getY(i), P.getZ(i)], t: [U.getX(i), 1 - U.getY(i)] });
  const mid = (a, b) => ({ p: a.p.map((v, k) => (v + b.p[k]) / 2), t: a.t.map((v, k) => (v + b.t[k]) / 2) });
  const put = (c) => { corner.push(idOf(c.p)); uvs.push(...c.t); };
  for (let i = 0; i < P.count; i += 3) {
    const [a, b, c] = [get(i), get(i + 1), get(i + 2)], [ab, bc, ca] = [mid(a, b), mid(b, c), mid(c, a)];
    for (const t of [[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]]) t.forEach(put);
  }
  return { points, uvs, corner };
})();

/** Smooth normals across texture seams. */
function normalsOf(points, corner) {
  const n = points.map(() => new V3()), [a, b, c] = [new V3(), new V3(), new V3()];
  for (let i = 0; i < corner.length; i += 3) {
    a.fromArray(points[corner[i]]); b.fromArray(points[corner[i + 1]]); c.fromArray(points[corner[i + 2]]);
    b.sub(a); c.sub(a); b.cross(c);
    for (let k = 0; k < 3; k++) n[corner[i + k]].add(b);
  }
  return n.map((v) => v.normalize());
}

/** First hit looking straight down on a list of triangles. */
function heightField(points, corner) {
  const G = 44, cells = Array.from({ length: G * G }, () => []);
  const cell = (v) => clamp(Math.floor(((v + 1.5) / 3) * G), 0, G - 1);
  for (let i = 0; i < corner.length; i += 3) {
    const t = [0, 1, 2].map((k) => points[corner[i + k]]);
    const [xs, ys] = [t.map((p) => p[0]), t.map((p) => p[1])];
    for (let x = cell(Math.min(...xs)); x <= cell(Math.max(...xs)); x++) for (let y = cell(Math.min(...ys)); y <= cell(Math.max(...ys)); y++) cells[y * G + x].push(t);
  }
  return (x, y, bottom = false) => {
    let best = null;
    for (const [a, b, c] of cells[cell(y) * G + cell(x)]) {
      const d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
      if (Math.abs(d) < 1e-12) continue;
      const u = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / d, v = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / d, w = 1 - u - v;
      if (u < -1e-6 || v < -1e-6 || w < -1e-6) continue;
      const z = u * a[2] + v * b[2] + w * c[2];
      if (best === null || (bottom ? z < best : z > best)) best = z;
    }
    return best;
  };
}

// ---------- mesh builder: one bucket per material ----------
class Part {
  constructor() { this.p = []; this.n = []; this.c = []; this.t = []; this.i = []; }
  add(points, normals, colours, index, uvs) {
    const o = this.p.length / 3;
    points.forEach((q, k) => { this.p.push(...q); this.n.push(normals[k].x, normals[k].y, normals[k].z); this.c.push(...colours[k]); if (uvs) this.t.push(uvs[k * 2], uvs[k * 2 + 1]); });
    index.forEach((k) => this.i.push(k + o));
  }
}
const rgb = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; }; // linear
const mix = (a, b, t) => a.map((v, k) => lerp(v, b[k], t));

/** Ball with shared vertices, ready to be squeezed into any lump. */
function ball(detail) {
  const g = new THREE.IcosahedronGeometry(1, detail), P = g.attributes.position, map = new Map(), pts = [], idx = [];
  for (let i = 0; i < P.count; i++) { const q = [P.getX(i), P.getY(i), P.getZ(i)], k = q.map((v) => v.toFixed(4)).join(); if (!map.has(k)) { map.set(k, pts.length); pts.push(q); } idx.push(map.get(k)); }
  return { pts, idx };
}
const BALL = { big: ball(12), mid: ball(7), small: ball(3) };
const DETAIL = (s) => (s > 0.15 ? BALL.big : s > 0.07 ? BALL.mid : BALL.small);

const frame = (n, spin) => new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new V3(0, 0, 1), n)).multiply(new THREE.Matrix4().makeRotationZ(spin));

/** Melted chocolate: a snapped piece whose corners have gone soft and wet. */
function chunk(part, at, n, size, seed, colour, { flat = 0.5, cut = 3 } = {}) {
  const r = seeded(seed), { pts, idx } = DETAIL(size), m = frame(n, r() * TAU), v = new V3();
  const planes = Array.from({ length: cut }, () => { const a = r() * TAU; return [Math.cos(a), Math.sin(a), (r() - 0.5) * 0.5, 0.58 + r() * 0.24]; });
  const stretch = 0.72 + r() * 0.35;
  const out = pts.map((q) => {
    let [x, y, z] = q;
    for (const [a, b, c, d] of planes) { const q = x * a + y * b + z * c - d, o = (q + Math.hypot(q, 0.3)) * 0.4; x -= a * o; y -= b * o; z -= c * o; }
    const top = Math.max(0, z);
    z = Math.sign(z) * Math.abs(z) ** 0.8 * flat;
    z -= top * 0.16 * Math.exp(-((x + 0.1) ** 2 + (y - 0.05) ** 2) * 5); // the dimple in a melted disc
    const k = 1 + noise(q[0] * 1.7 + seed, q[1] * 1.7, q[2] * 1.7) * 0.14;
    return v.set(x * k * size, y * k * size * stretch, z * k * size).applyMatrix4(m).add(at).toArray();
  });
  part.add(out, normalsOf(out, idx), out.map((_, k) => mix(colour, colour.map((c) => c * 0.72), clamp(0.5 - pts[k][2]))), idx);
}

/** A thin film that follows the surface: a melted smear, or a glaze. */
function film(part, height, { x: cx, y: cy, rx, ry, turn = 0, thick = 0.02, lip = 0.07, seed = 0, wobble = 0.16, around = 40, rings = 10 }, colour) {
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  sheet(part, around, rings, (u, v) => {
    const a = -u * TAU, k = 1 + noise(Math.cos(a) * 1.6 + seed, Math.sin(a) * 1.6, seed) * wobble * 2 + noise(Math.cos(a) * 4 + seed, Math.sin(a) * 4, seed) * wobble;
    const [ex, ey] = [Math.cos(a) * rx * k * (v + 0.002), Math.sin(a) * ry * k * (v + 0.002)], [x, y] = [cx + ex * c - ey * s, cy + ex * s + ey * c];
    let z = 0, w = 0; for (const [i, j] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) { const h = height(x + i * 0.02, y + j * 0.02); if (h !== null) { z += h; w++; } }
    const e = clamp(((1 - v) * Math.min(rx, ry)) / lip);
    return [x, y, (w ? z / w : 0) - 0.012 + Math.sqrt(1 - (1 - e) ** 2) * (thick + 0.012)];
  }, () => colour);
}
const smears = (d, part, list, colour, seed) => list.forEach(([x, y, rx, ry, turn], i) => film(part, d.height, { x, y, rx, ry, turn, thick: 0.02, lip: 0.045, seed: seed + i * 3, wobble: 0.22, around: 56, rings: 14 }, colour));

/** Flaky salt: thin, broken, see-through plates. */
function salt(part, at, n, size, seed) {
  const r = seeded(seed), sides = 4, m = frame(n.clone().add(new V3(r() - 0.5, r() - 0.5, 0).multiplyScalar(0.9)).normalize(), r() * TAU), v = new V3();
  const ring = (k, z) => Array.from({ length: sides }, (_, i) => { const a = (i / sides) * TAU + 0.4; return v.set(Math.cos(a) * size * k * (0.75 + r() * 0.5), Math.sin(a) * size * k * (0.6 + r() * 0.4), z * size).applyMatrix4(m).add(at).toArray(); });
  const pts = [], idx = [];
  const [a, b] = [ring(1, -0.15), ring(0.62, 0.4)];
  const face = (...q) => { const o = pts.length; pts.push(...q); for (let k = 1; k < q.length - 1; k++) idx.push(o, o + k, o + k + 1); };
  for (let i = 0; i < sides; i++) { const j = (i + 1) % sides; face(a[i], a[j], b[j], b[i]); }
  face(...b);
  part.add(pts, normalsOf(pts, idx), pts.map(() => [1, 1, 1]), idx);
}

/** Drizzle: a soft rope laid over whatever is underneath. */
function rope(part, line, radius, colour, seed) {
  const S = 10, pts = [], idx = [], t = new V3(), side = new V3(), up = new V3();
  line.forEach((q, i) => {
    t.fromArray(line[Math.min(line.length - 1, i + 1)]).sub(up.fromArray(line[Math.max(0, i - 1)])).normalize();
    side.crossVectors(t, up.set(0, 0, 1)).normalize(); up.crossVectors(side, t);
    const end = Math.sqrt(clamp(Math.min(i, line.length - 1 - i) / 3)), w = radius * (1 + noise(i * 0.21, seed, 0) * 0.42) * Math.max(0.05, end);
    for (let k = 0; k < S; k++) { const a = (k / S) * TAU; pts.push([0, 1, 2].map((c) => q[c] + side.getComponent(c) * Math.cos(a) * w * 1.12 + up.getComponent(c) * Math.sin(a) * w * 0.8)); }
  });
  for (let i = 0; i < line.length - 1; i++) for (let k = 0; k < S; k++) { const [a, b, c, d] = [i * S + k, i * S + ((k + 1) % S), (i + 1) * S + k, (i + 1) * S + ((k + 1) % S)]; idx.push(a, c, b, b, c, d); }
  part.add(pts, normalsOf(pts, idx), pts.map(() => colour), idx);
}

/** Grid of points turned into a surface. */
function sheet(part, cols, rows, point, colour, uv) {
  const pts = [], cl = [], tx = [], idx = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { const [u, v] = [i / (cols - 1), j / (rows - 1)]; pts.push(point(u, v)); cl.push(colour(u, v, pts.at(-1))); if (uv) tx.push(...uv(u, v)); }
  for (let j = 0; j < rows - 1; j++) for (let i = 0; i < cols - 1; i++) { const a = j * cols + i; idx.push(a, a + 1, a + cols, a + 1, a + cols + 1, a + cols); }
  part.add(pts, normalsOf(pts, idx), cl, idx, uv && tx);
}

// ---------- the five ----------
const MILK = rgb("#55301d"), DARK = rgb("#25130d"), WHITE = rgb("#f3dfb4"), NUTELLA = rgb("#3d2013");
const spots = (seed, list) => { const r = seeded(seed); return list.flatMap(([count, from, to, sizeA, sizeB, turn = 0]) => Array.from({ length: count }, (_, i) => { const a = ((i + r() * 0.55) / count) * TAU + turn, d = lerp(from, to, r()); return { x: Math.cos(a) * d, y: Math.sin(a) * d, s: lerp(sizeA, sizeB, r()), k: r() }; })); };

function dough(o) {
  // shape first, then push the dough up around each piece of chocolate
  const points = BASE.points.map(([x0, y0, z0]) => {
    const r = Math.hypot(x0, y0), a = Math.atan2(y0, x0);
    let k = 1; o.outline.forEach(([n, amp, ph]) => { k += amp * Math.cos(n * a + ph); });
    k *= o.width ?? 1;
    const [x, y] = [x0 * k * (o.mirror ? -1 : 1), y0 * k];
    let z = z0 * o.height + (z0 > 0 ? o.dome * (1 - r * r) : 0);
    const top = smooth(z0, -0.05, 0.1);
    const crag = noise(x * 2.4 + o.seed, y * 2.4, z * 2) * 0.05 + noise(x * 5.5 + o.seed, y * 5.5, z * 4) * 0.026 + noise(x * 12, y * 12 + o.seed, z * 9) * 0.02 + noise(x * 21 + o.seed, y * 21, z * 17) * 0.013;
    const crack = Math.abs(noise(x * 3.1 + 7 + o.seed, y * 3.1, 2)); // torn valleys, as when a thick cookie spreads
    z += top * o.rough * (crag - 0.06 * Math.exp(-crack * crack * 160));
    const side = (1 - top) * o.rough * crag * 0.6 + top * smooth(r, 0.8, 1) * crag * o.rough * 0.5;
    return [x * (1 + side), y * (1 + side), z];
  });
  for (const q of points) for (const c of o.chunks) { const d = Math.hypot(q[0] - c.x, q[1] - c.y) / c.s; if (d < 2 && q[2] > 0) q[2] += c.s * (0.26 * Math.exp(-(((d - 0.98) / 0.26) ** 2)) - 0.1 * Math.exp(-((d / 0.6) ** 2))); }
  const corner = o.mirror ? BASE.corner.flatMap((_, i, a) => (i % 3 ? [] : [a[i], a[i + 2], a[i + 1]])) : BASE.corner;
  const uvs = o.mirror ? Array.from({ length: BASE.corner.length }, (_, i) => { const b = i - (i % 3) + [0, 2, 1][i % 3]; return [BASE.uvs[b * 2], BASE.uvs[b * 2 + 1]]; }).flat() : BASE.uvs;
  return { points, corner, uvs, height: heightField(points, corner) };
}
/** Baked colour: toasted base, pale high spots, shadow where toppings sit. */
function bake(q, o) {
  const low = smooth(q[2], -0.12 * o.height, 0.06), r = Math.hypot(q[0], q[1]);
  let c = mix([0.7, 0.55, 0.42], [1, 1, 1], low);
  c = mix(c, [0.98, 0.82, 0.62], smooth(r, 0.72, 1.02) * 0.5);
  let shade = 1;
  for (const k of o.chunks) { const d = Math.hypot(q[0] - k.x, q[1] - k.y) / k.s; if (d < 1.7 && q[2] > 0) shade *= 1 - 0.42 * Math.exp(-(((d - 0.92) / 0.2) ** 2)); }
  return c.map((v, i) => v * lerp(1, shade, [0.85, 1, 1.12][i]));
}
function emit(d, o) {
  const part = new Part(), n = normalsOf(d.points, d.corner);
  part.add(d.corner.map((k) => d.points[k]), d.corner.map((k) => n[k]), d.corner.map((k) => bake(d.points[k], o)), d.corner.map((_, i) => i), d.uvs);
  return part;
}
const slope = (h, x, y, e = 0.05) => { const c = h(x, y); if (c === null) return new V3(0, 0, 1); const s = (dx, dy) => h(x + dx, y + dy) ?? c; return new V3(s(-e, 0) - s(e, 0), s(0, -e) - s(0, e), 2 * e).normalize(); };
const place = (d, c, sink) => { const z = d.height(c.x, c.y); return z === null ? null : { at: new V3(c.x, c.y, z), n: slope(d.height, c.x, c.y, c.s * 0.6), sink }; };
function dot(d, part, list, colourOf, seed, options) { list.forEach((c, i) => { const w = place(d, c); if (!w) return; w.at.addScaledVector(w.n, c.s * (options?.lift ?? 0.06)); chunk(part, w.at, w.n, c.s, seed + i * 13, colourOf(c, i), options); }); }
function sprinkle(d, part, count, spread, seed, lift = 0.01, size = 0.026) { const r = seeded(seed); for (let i = 0; i < count; i++) { const a = r() * TAU, q = Math.sqrt(r()) * spread, [x, y] = [Math.cos(a) * q, Math.sin(a) * q], z = d.height(x, y); if (z !== null) salt(part, new V3(x, y, z + lift), slope(d.height, x, y), size * (0.65 + r() * 0.9), seed + i * 7); } }

const cookies = {};

{ // James Dean Day Dream: thick, golden, big melted milk chocolate, salt
  // Open, cracked dough in the middle: that is what the lens rushes into
  const big = [[-0.42, 0.5, 0.26], [0.5, 0.43, 0.22], [-0.62, -0.1, 0.17], [0.62, -0.16, 0.24], [0.2, -0.6, 0.23], [-0.34, -0.5, 0.2], [0.06, 0.66, 0.13], [0.3, 0.14, 0.11], [-0.2, 0.13, 0.085], [-0.72, 0.2, 0.09], [0.44, -0.42, 0.075], [-0.04, -0.3, 0.07], [-0.1, 0.42, 0.06], [0.74, 0.2, 0.08], [-0.6, -0.38, 0.07], [0.0, -0.8, 0.07]].map(([x, y, s], i) => ({ x, y, s, k: (i * 0.37) % 1 }));
  const o = { seed: 3, height: 1.75, dome: 0.13, rough: 1.15, width: 0.97, outline: [[2, 0.02, 0.4], [3, 0.018, 1], [5, 0.014, 2]], chunks: big };
  const d = dough(o), chocolate = new Part(), flakes = new Part();
  dot(d, chocolate, o.chunks, (c) => mix(MILK, DARK, c.k * 0.35), 100, { flat: 0.5, lift: -0.03 });
  smears(d, chocolate, [[0.3, 0.38, 0.13, 0.05, 0.5], [-0.42, 0.24, 0.12, 0.04, 1.9], [0.38, -0.5, 0.11, 0.045, 0.3], [-0.46, -0.36, 0.1, 0.04, 2.4], [0.5, 0.06, 0.1, 0.035, 1.2]], mix(MILK, DARK, 0.2), 5);
  sprinkle(d, flakes, 30, 0.8, 41, 0.012, 0.03);
  cookies.james = { dough: emit(d, o), chocolate, salt: flakes };
}

let bougie;
{ // The Bougie Cookie: caramel is poured live over this one
  const o = { seed: 11, height: 1.3, dome: 0.05, rough: 0.7, width: 1.01, mirror: true, outline: [[2, 0.03, 2], [3, 0.012, 0], [4, 0.016, 1]], chunks: spots(5, [[7, 0.5, 0.76, 0.06, 0.15], [4, 0.1, 0.4, 0.07, 0.14]]) };
  const d = (bougie = dough(o)), chocolate = new Part(), flakes = new Part();
  dot(d, chocolate, o.chunks, () => MILK, 500, { flat: 0.4, lift: -0.06 });
  sprinkle(d, flakes, 26, 0.7, 77, 0.062, 0.03);
  cookies.bougie = { dough: emit(d, o), chocolate, salt: flakes };
}

{ // XOXO: dark, milk and white pieces under three drizzles
  const o = { seed: 23, height: 1.42, dome: 0.08, rough: 1, width: 0.98, outline: [[2, 0.035, 3.6], [3, 0.026, 2], [5, 0.016, 0.5]], chunks: spots(17, [[8, 0.48, 0.7, 0.1, 0.21], [4, 0.12, 0.34, 0.12, 0.22, 0.6], [7, 0.7, 0.82, 0.05, 0.1, 0.3]]) };
  const d = dough(o), chocolate = new Part(), white = new Part();
  o.chunks.forEach((c, i) => dot(d, i % 3 === 2 ? white : chocolate, [c], () => [DARK, MILK, WHITE][i % 3], 700 + i * 31, { flat: 0.56, lift: 0.02 }));
  const all = heightField(d.points, d.corner);
  const drizzle = (part, colour, angle, count, radius, seed, lift) => {
    const line = [], [c, s] = [Math.cos(angle), Math.sin(angle)], steps = count * 34;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps, across = lerp(-0.84, 0.84, t) + noise(t * 9, seed, 0) * 0.05, reach = Math.sqrt(Math.max(0, 1 - across * across)) * 0.97;
      const along = Math.sin(t * count * Math.PI) * reach * (0.9 + noise(t * 5, seed, 4) * 0.1);
      const [x, y] = [across * c - along * s, across * s + along * c];
      let z = all(x, y);
      for (const k of o.chunks) { const q = Math.hypot(x - k.x, y - k.y) / k.s; if (z !== null && q < 1) z += k.s * 0.48 * Math.sqrt(1 - q * q); }
      const edge = Math.hypot(x, y); // over the side it hangs
      line.push([x, y, z === null ? NaN : z + radius * lift - smooth(edge, 0.95, 1.05) * 0.08]);
    }
    for (let i = 0; i < line.length; i++) if (Number.isNaN(line[i][2])) line[i][2] = (line.slice(0, i).reverse().find((q) => !Number.isNaN(q[2])) ?? [0, 0, 0.1])[2] - 0.03;
    for (let k = 0; k < 3; k++) { const c = line.map((q) => q[2]); for (let i = 1; i < line.length - 1; i++) line[i][2] = Math.max(c[i] - 0.004, c[i] * 0.4 + (c[i - 1] + c[i + 1]) * 0.3); }
    rope(part, line, radius, colour, seed);
  };
  drizzle(chocolate, DARK, 0.5, 6, 0.034, 1, 0.35);
  drizzle(chocolate, mix(MILK, [0.3, 0.16, 0.085], 0.35), 0.95, 5, 0.03, 2, 0.8);
  drizzle(white, WHITE, -0.55, 6, 0.036, 3, 1.1);
  cookies.xoxo = { dough: emit(d, o), chocolate, white };
}

{ // Netflix & S'mores: snapped in two, Nutella in the middle, toasted marshmallow
  const o = { seed: 31, height: 1.6, dome: 0.06, rough: 1.05, width: 0.97, outline: [[2, 0.02, 1.2], [3, 0.03, 4], [4, 0.014, 2]], chunks: [{ x: -0.62, y: 0.4, s: 0.13, k: 0 }, { x: 0.66, y: -0.34, s: 0.14, k: 0 }, { x: -0.7, y: -0.3, s: 0.11, k: 0 }, { x: 0.36, y: 0.74, s: 0.12, k: 0 }] };
  const d = dough(o), part = new Part(), chocolate = new Part(), goo = new Part(), mallow = new Part();
  const tear = (y) => 0.05 * Math.sin(y * 2.6 + 0.5) + 0.035 * Math.sin(y * 7) + noise(y * 9, 4, 0) * 0.03;
  const open = 0.15, tilt = 0.15;
  const move = (q, s) => { const [x, z] = [q[0], q[2]], [c, n] = [Math.cos(tilt), Math.sin(tilt) * s]; return [x * c + z * n + s * open, q[1], -x * n + z * c + 0.1]; };
  const nor = normalsOf(d.points, d.corner), halves = [];
  for (const s of [-1, 1]) {
    const pts = [], uv = [], cl = [], ns = [], idx = [];
    const add = (c) => { pts.push(move(c.p, s)); const m = move([c.n.x, c.n.y, c.n.z], s), z = move([0, 0, 0], s); ns.push(new V3(m[0] - z[0], m[1], m[2] - z[2]).normalize()); uv.push(...c.t); cl.push(bake(c.p, o)); return pts.length - 1; };
    for (let i = 0; i < d.corner.length; i += 3) {
      const tri = [0, 1, 2].map((k) => ({ p: d.points[d.corner[i + k]], n: nor[d.corner[i + k]], t: [d.uvs[(i + k) * 2], d.uvs[(i + k) * 2 + 1]] }));
      const f = tri.map((c) => (c.p[0] - tear(c.p[1])) * s);
      const poly = [];
      for (let k = 0; k < 3; k++) { const [a, b, fa, fb] = [tri[k], tri[(k + 1) % 3], f[k], f[(k + 1) % 3]]; if (fa >= 0) poly.push(a); if (fa * fb < 0) { const w = fa / (fa - fb); poly.push({ p: a.p.map((v, c) => lerp(v, b.p[c], w)), n: a.n.clone().lerp(b.n, w), t: a.t.map((v, c) => lerp(v, b.t[c], w)) }); } }
      if (poly.length > 2) { const q = poly.map(add); for (let k = 1; k < q.length - 1; k++) idx.push(q[0], q[k], q[k + 1]); }
    }
    part.add(pts, ns, cl, idx, uv);
    // the torn face: soft, bright crumb
    let [y0, y1] = [-1, 1]; while (d.height(tear(y0), y0) === null) y0 += 0.004; while (d.height(tear(y1), y1) === null) y1 -= 0.004;
    const face = (u, v) => { const y = lerp(y0, y1, u), [lo, hi] = [d.height(tear(y), y, true), d.height(tear(y), y)]; const z = lerp(lo, hi, v), e = Math.sin(v * Math.PI) ** 0.5 * Math.sin(u * Math.PI) ** 0.3; return move([tear(y) - s * e * (0.035 + noise(y * 9, z * 9, s * 5) * 0.045 + noise(y * 22, z * 22, s) * 0.024), y, z], s); };
    sheet(part, 110, 16, s > 0 ? (u, v) => face(1 - u, v) : face, (u, v) => mix([1.22, 1.14, 0.86], [0.85, 0.62, 0.42], Math.abs(v - 0.5) ** 2 * 3), (u, v) => [0.3 + u * 0.22, 0.66 + v * 0.05]);
    halves.push(pts.concat()); halves.at(-1).idx = idx;
  }
  const joined = { points: [...halves[0], ...halves[1]], corner: [...halves[0].idx, ...halves[1].idx.map((k) => k + halves[0].length)] };
  const top = heightField(joined.points, joined.corner);
  // Nutella: fills the gap, climbs out and slumps over both sides
  const [C, R] = [60, 120], Z = [], D = [];
  const half = (y, s) => (0.33 + noise(y * 3.2, s * 3, 1) * 0.13 + noise(y * 7, s * 5, 2) * 0.04) * Math.sqrt(clamp(1 - (y / 0.98) ** 4));
  for (let j = 0; j < R; j++) for (let i = 0; i < C; i++) { const y = lerp(-0.96, 0.96, j / (R - 1)), u = lerp(-1, 1, i / (C - 1)), x = tear(y) + u * half(y, Math.sign(u) || 1); const fill = 0.33 + noise(y * 3, 0, 8) * 0.05 - 0.42 * smooth(Math.abs(y), 0.62, 1); Z.push(Math.max(top(x, y) ?? -0.2, fill)); D.push((1 - Math.abs(u)) * half(y, 1)); }
  for (let pass = 0; pass < 12; pass++) { const c = Z.slice(); for (let j = 1; j < R - 1; j++) for (let i = 1; i < C - 1; i++) { const a = j * C + i; Z[a] = c[a] * 0.4 + (c[a - 1] + c[a + 1] + c[a - C] + c[a + C]) * 0.15; } }
  sheet(goo, C, R, (u, v) => { const [i, j] = [Math.round(u * (C - 1)), Math.round(v * (R - 1))], y = lerp(-0.96, 0.96, v), w = u * 2 - 1, a = j * C + i, x = tear(y) + w * half(y, Math.sign(w) || 1); const e = clamp(Math.min(D[a], (1 - Math.abs(y / 0.96)) * 0.8) / 0.1), lip = (1 - (1 - e) ** 2) ** 0.6; return [x, y, Z[a] - 0.05 + lip * (0.1 + noise(x * 4, y * 4, 6) * 0.03 + 0.03 * Math.sin(y * 9 + x * 7))]; }, () => NUTELLA);
  dot({ height: (x, y) => top(x + Math.sign(x) * open, y) }, chocolate, [], () => MILK, 1);
  for (const [i, c] of o.chunks.entries()) { const x = c.x + Math.sign(c.x) * open, z = top(x, c.y); if (z !== null) chunk(chocolate, new V3(x, c.y, z - 0.02), slope(top, x, c.y), c.s, 900 + i, MILK); }
  // marshmallows: puffed, slumped at the foot, scorched on top
  [[-0.5, 0.06, 0.25, 0.3], [0.54, 0.24, 0.26, 1.2], [0.42, -0.42, 0.22, 2.2], [-0.4, -0.52, 0.23, 0.8], [-0.3, 0.6, 0.21, 1.9], [0.06, 0.06, 0.2, 0.5]].forEach(([x, y, s, turn], n) => {
    const { pts, idx } = BALL.big, z = (n === 5 ? 0.42 : top(x, y) ?? 0.2) - 0.03, up = n === 5 ? new V3(0.1, -0.1, 1).normalize() : slope(top, x, y, 0.15), m = frame(up, turn), v = new V3();
    const box = (t) => Math.sign(t) * Math.abs(t) ** 0.62;
    const out = pts.map((q) => { const foot = 1 + 0.2 * smooth(-q[2], -0.2, 0.9), k = 1 + noise(q[0] * 1.8 + n * 5, q[1] * 1.8, q[2] * 1.8) * 0.1 + noise(q[0] * 7 + n, q[1] * 7, q[2] * 7) * 0.012; return v.set(box(q[0]) * s * 0.86 * foot * k, box(q[1]) * s * 0.8 * foot * k, (box(q[2]) * 0.62 + 0.34) * s * k).applyMatrix4(m).add(new V3(x, y, z)).toArray(); });
    const colour = pts.map((q) => { const t = smooth(q[2] + noise(q[0] * 2.4 + n * 3, q[1] * 2.4, 7) * 0.55 + noise(q[0] * 7, q[1] * 7 + n, 2) * 0.16, 0.2, 1.15); const c = mix(rgb("#fff3df"), rgb("#dd9d50"), smooth(t, 0.08, 0.5)); return mix(c, rgb("#5a2a10"), smooth(t, 0.52, 1) * 0.85); });
    mallow.add(out, normalsOf(out, idx), colour, idx);
  });
  cookies.netflix = { dough: part, chocolate, nutella: goo, marshmallow: mallow };
}

{ // Golden Girl: flatter, honey glazed, croissant shards on top
  const o = { seed: 47, height: 0.92, dome: 0.03, rough: 0.55, width: 1.07, mirror: true, outline: [[2, 0.012, 0], [3, 0.01, 2], [7, 0.008, 1]], chunks: [] };
  const d = dough(o), glaze = new Part(), pastry = new Part();
  // A torn piece of croissant: rolled leaves, one inside the other, each ending a little further out
  const torn = (x, y, size, long, turn, lean, seed) => {
    const r = seeded(seed), leaves = 6, z = d.height(x, y) ?? 0.1, v = new V3();
    const m = new THREE.Matrix4().makeRotationZ(turn).multiply(new THREE.Matrix4().makeRotationY(lean));
    for (let l = 0; l < leaves; l++) {
      const R = size * (1 - l * 0.145), L = long * (0.8 + l * 0.055 + r() * 0.05), off = (r() - 0.5) * size * 0.12, gap = r() * 0.5;
      sheet(pastry, 34, 20, (u, w) => {
        const s = u * 2 - 1, a = (w * 2 - 1) * (1.75 + gap * 0.3);
        const jag = 1 - 0.13 * Math.abs(noise(a * 4 + seed, l * 3, s > 0 ? 1 : 5)) - 0.07 * Math.abs(noise(a * 13 + seed, l, 8));
        const sag = 1 - 0.13 * s * s + noise(s * 2.4 + seed, a * 1.6, l) * 0.1 + noise(s * 9 + seed, a * 5, l) * 0.03;
        const blister = Math.max(0, noise(s * 5 + seed, a * 4, 3 + l)) * 0.06;
        // croissant shape: fat at one end, thin at the other, each roll stepping over the last
        const roll = (u * 3.2 + Math.sin(a) * 0.12) % 1, taper = (1.12 - 0.5 * u ** 1.5) * (1 + (l === 0 ? 0.17 : 0.05) * (1 - roll) ** 1.6);
        return v.set(s * L * jag + off, Math.sin(a) * R * sag * taper, Math.cos(a) * R * (sag + blister) * taper * 0.9).applyMatrix4(m).add(new V3(x, y, z - size * 0.22)).toArray();
      }, (u, w) => {
        const s = Math.abs(u * 2 - 1), a = (w * 2 - 1) * 1.75, n = noise(u * 7 + seed, w * 6, l), up = Math.cos(a);
        const rib = 0.5 + 0.5 * Math.sin(a * 13 + n * 3 + u * 5);
        let c = l === 0 ? mix(mix(rgb("#e2a550"), rgb("#9a5118"), clamp(up * 0.5 + n * 0.5 + rib * 0.3)), rgb("#5e2a0b"), smooth((u * 3.2 + Math.sin(a) * 0.12) % 1, 0.16, 0) * 0.75) : mix(rgb("#f7dfa6"), rgb("#e6b765"), clamp(0.3 + n * 0.8 + rib * 0.25));
        return mix(c, rgb("#5e2a0b"), smooth(s + n * 0.12, 0.86, 1.04) * (l === 0 ? 0.95 : 0.7)); // baked edges
      });
    }
  };
  torn(-0.38, 0.36, 0.2, 0.36, 0.55, 0.12, 3);
  torn(0.36, 0.44, 0.14, 0.25, -0.75, -0.14, 11);
  torn(0.12, -0.04, 0.22, 0.4, 0.15, 0.1, 19);
  torn(-0.42, -0.4, 0.15, 0.27, 2.0, -0.1, 27);
  torn(0.42, -0.48, 0.18, 0.31, -0.35, 0.14, 35);
  torn(-0.72, -0.02, 0.09, 0.15, 1.2, 0.05, 43);
  const r = seeded(91), leaf = (x, y, size, turn, tilt, seed) => {
    const z = d.height(x, y) ?? 0.1, m = new THREE.Matrix4().makeRotationZ(turn).multiply(new THREE.Matrix4().makeRotationX(tilt)), v = new V3();
    sheet(pastry, 12, 7, (u, w) => { const [s, t] = [u * 2 - 1, w * 2 - 1], k = 1 - 0.3 * Math.abs(noise(s * 3 + seed, t * 3, 1)); return v.set(s * size * k, t * size * 0.55 * k * Math.sqrt(1 - s * s * 0.6), size * (0.1 - 0.3 * t * t)).applyMatrix4(m).add(new V3(x, y, z + size * 0.1)).toArray(); },
      (u, w) => mix(rgb("#ecb861"), rgb("#8a4713"), smooth(Math.max(Math.abs(u * 2 - 1), Math.abs(w * 2 - 1)), 0.5, 1.05)));
  };
  for (let i = 0; i < 26; i++) { const a = r() * TAU, q = 0.15 + Math.sqrt(r()) * 0.62; leaf(Math.cos(a) * q, Math.sin(a) * q, 0.03 + r() * r() * 0.07, r() * TAU, (r() - 0.5) * 0.5, i * 5); }
  // One honey glaze, lying over dough and pastry alike
  const crust = heightField(Array.from({ length: pastry.p.length / 3 }, (_, i) => pastry.p.slice(i * 3, i * 3 + 3)), pastry.i);
  const both = (x, y) => { const h = d.height(x, y); return h === null ? null : Math.max(h, crust(x, y) ?? -1); };
  film(glaze, both, { x: 0, y: 0, rx: 0.93, ry: 0.93, thick: 0.02, lip: 0.06, seed: 4, wobble: 0.045, around: 220, rings: 80 }, [1, 1, 1]);
  cookies.golden = { dough: emit(d, o), glaze, pastry };
}

// ---------- caramel profile, from the finished Bougie dough ----------
{
  const ANGLES = 128, STEPS = 64, d = bougie;
  const g3 = new THREE.BufferGeometry(); g3.setAttribute("position", new THREE.BufferAttribute(new Float32Array(d.corner.flatMap((k) => d.points[k])), 3));
  const target = new THREE.Mesh(g3, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), ray = new THREE.Raycaster();
  let g = Array.from({ length: ANGLES }, (_, i) => {
    const th = (i / ANGLES) * TAU, [cx, cy] = [Math.cos(th), Math.sin(th)], line = [];
    for (let r = 0.001; r <= 0.62; r += 0.03) line.push([r, d.height(cx * r, cy * r)]);
    for (let e = 82; e >= -62; e -= 9) { const a = (e * Math.PI) / 180; ray.set(new V3(cx * 0.62, cy * 0.62, 0), new V3(cx * Math.cos(a), cy * Math.cos(a), Math.sin(a))); const h = ray.intersectObject(target).pop(); if (h) line.push([Math.hypot(h.point.x, h.point.y), h.point.z]); }
    const len = [0]; for (let k = 1; k < line.length; k++) len.push(len[k - 1] + Math.hypot(line[k][0] - line[k - 1][0], line[k][1] - line[k - 1][1]));
    return Array.from({ length: STEPS }, (_, k) => { const t = (k / (STEPS - 1)) * len.at(-1); let j = 0; while (j < len.length - 2 && len[j + 1] < t) j++; const f = clamp((t - len[j]) / (len[j + 1] - len[j] || 1)); return [0, 1].map((c) => lerp(line[j][c], line[j + 1][c], f)); });
  });
  for (let pass = 0; pass < 22; pass++) g = g.map((row, i) => row.map((pt, k) => pt.map((v, c) => (k === 0 && c === 0 ? 0 : v * 0.4 + (g[(i + 1) % ANGLES][k][c] + g[(i + ANGLES - 1) % ANGLES][k][c] + (k ? row[k - 1][c] : v) + (k < STEPS - 1 ? row[k + 1][c] : v)) * 0.15))));
  for (let k = 0; k < 6; k++) { const mean = g.reduce((t, row) => t + row[k][1], 0) / ANGLES; g.forEach((row) => { row[k][1] += (mean - row[k][1]) * (1 - k / 6); }); }
  g = g.map((_, i) => g[i].map((pt, k) => { const half = Math.min(ANGLES / 2, Math.round((0.1 / Math.max(0.02, pt[0])) * (ANGLES / TAU))); let [r, z, w] = [0, 0, 0]; for (let o = -half; o <= half; o++) { const q = g[(i + o + ANGLES * 2) % ANGLES][k], f = 1 - Math.abs(o) / (half + 1); r += q[0] * f; z += q[1] * f; w += f; } return [r / w, z / w]; }));
  const data = new Int16Array(ANGLES * STEPS * 2);
  g.forEach((row, i) => row.forEach((pt, k) => pt.forEach((v, c) => { data[(i * STEPS + k) * 2 + c] = Math.round(v * 20000); })));
  fs.writeFileSync(OUT + "caramel-profile.bin", Buffer.from(data.buffer));
}

// ---------- GLB ----------
const doc = new Document(), buffer = doc.createBuffer(), scene = doc.createScene();
const attr = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
for (const [name, parts] of Object.entries(cookies)) {
  let low = 9, tris = 0;
  for (let i = 2; i < parts.dough.p.length; i += 3) low = Math.min(low, parts.dough.p[i]);
  for (const [kind, q] of Object.entries(parts)) {
    if (!q.i.length) continue;
    tris += q.i.length / 3;
    const prim = doc.createPrimitive().setAttribute("POSITION", attr("VEC3", new Float32Array(q.p))).setAttribute("NORMAL", attr("VEC3", new Float32Array(q.n))).setIndices(attr("SCALAR", new Uint32Array(q.i)));
    prim.setAttribute("COLOR_0", attr("VEC3", new Float32Array(q.c.map((v) => clamp(v / 1.25)))));
    if (q.t.length) prim.setAttribute("TEXCOORD_0", attr("VEC2", new Float32Array(q.t)));
    scene.addChild(doc.createNode(`${name}_${kind}`).setMesh(doc.createMesh(`${name}_${kind}`).addPrimitive(prim)));
  }
  console.log(name, Object.keys(parts).join(" "), tris, "triangles, rests at", low.toFixed(3));
}
await MeshoptEncoder.ready;
await doc.transform(weld(), meshopt({ encoder: MeshoptEncoder, level: "medium" }));
await new NodeIO().registerExtensions([EXTMeshoptCompression, KHRMeshQuantization]).registerDependencies({ "meshopt.encoder": MeshoptEncoder }).write(OUT + "cookies.glb", doc);
console.log("cookies.glb", kb(fs.statSync(OUT + "cookies.glb").size));
await texturing;
