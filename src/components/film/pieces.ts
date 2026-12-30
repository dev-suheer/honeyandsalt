import { BufferGeometry, DataTexture, IcosahedronGeometry, LinearFilter, Vector3 } from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/** Small repeatable random numbers, so every visit sees the same film. */
export function seeded(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

const bump = (v: Vector3, f: number, s: number) =>
  Math.sin(v.x * f + s) * Math.cos(v.y * f * 1.13 + s * 1.7) + Math.sin(v.z * f * 0.91 + s * 2.3) * Math.cos(v.x * f * 1.31 - s);

/**
 * A broken-off piece: a lumpy ball, snapped flat along a few random planes.
 * UVs land on a patch of clean dough in the cookie's own texture.
 */
export function brokenPiece(seed: number, breaks: number, roughness: number): BufferGeometry {
  const random = seeded(seed);
  const source = new IcosahedronGeometry(1, 3);
  source.deleteAttribute("uv");
  source.deleteAttribute("normal");
  const geometry = mergeVertices(source);
  const planes = Array.from({ length: breaks }, () => ({
    n: new Vector3(random() * 2 - 1, random() * 2 - 1, random() * 2 - 1).normalize(),
    d: 0.42 + random() * 0.32,
  }));
  const stretch = [1, 0.62 + random() * 0.3, 0.7 + random() * 0.35];
  const at = geometry.attributes.position;
  const uv = new Float32Array(at.count * 2);
  const v = new Vector3();
  const [u0, v0] = [0.36 + random() * 0.04, 0.7 + random() * 0.025];
  for (let i = 0; i < at.count; i++) {
    v.fromBufferAttribute(at, i);
    v.multiplyScalar(1 + bump(v, 2.6, seed) * 0.12);
    for (const { n, d } of planes) {
      const over = v.dot(n) - d;
      if (over > 0) v.addScaledVector(n, -over * 0.94);
    }
    v.multiplyScalar(1 + (bump(v, 7, seed) * 0.6 + bump(v, 15, seed + 4) * 0.4) * roughness);
    at.setXYZ(i, v.x * stretch[0], v.y * stretch[1], v.z * stretch[2]);
    uv[i * 2] = u0 + (v.x + v.z * 0.5) * 0.032;
    uv[i * 2 + 1] = v0 + (v.y + v.z * 0.5) * 0.02;
  }
  geometry.setAttribute("uv", new (at.constructor as typeof import("three").BufferAttribute)(uv, 2));
  geometry.computeVertexNormals();
  return geometry;
}

/** Round falloff for shadows and pools of light. `core` is the solid middle. */
export function softDisc(core: number, power = 1) {
  const n = 128;
  const data = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    const x = ((i % n) + 0.5) / (n / 2) - 1;
    const y = (Math.floor(i / n) + 0.5) / (n / 2) - 1;
    const t = Math.min(1, Math.max(0, (1 - Math.hypot(x, y)) / (1 - core)));
    data.fill((t * t * (3 - 2 * t)) ** power * 255, i * 4, i * 4 + 4);
  }
  const texture = new DataTexture(data, n, n);
  texture.magFilter = texture.minFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
