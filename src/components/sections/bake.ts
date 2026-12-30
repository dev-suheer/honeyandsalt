import { BoxGeometry, BufferAttribute, BufferGeometry, Color, IcosahedronGeometry, Matrix4, MeshPhysicalMaterial, RepeatWrapping, Texture, Vector3 } from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { seeded } from "../film/pieces";
import { clamp, smoothstep } from "../film/tracks";

const hash = (x: number, y: number, z: number) => {
  let h = (x * 374761393 + y * 668265263 + z * 1274126177) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 2147483648 - 1;
};
const fade = (t: number) => t * t * (3 - 2 * t);

/** Smooth noise, about -1 to 1. */
export function noise(x: number, y: number, z: number) {
  const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const [u, v, w] = [fade(x - i), fade(y - j), fade(z - k)];
  let sum = 0;
  for (let c = 0; c < 8; c++) {
    const [a, b, d] = [c & 1, (c >> 1) & 1, c >> 2];
    sum += hash(i + a, j + b, k + d) * (a ? u : 1 - u) * (b ? v : 1 - v) * (d ? w : 1 - w);
  }
  return sum;
}

/** Recomputes normals as one skin, even where the mesh is split at its edges. */
function skin(geometry: BufferGeometry, keys: string[]) {
  const at = geometry.attributes.position as BufferAttribute;
  const index = geometry.index!;
  const sums = new Map<string, Vector3>();
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  for (let i = 0; i < index.count; i += 3) {
    const [x, y, z] = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    a.fromBufferAttribute(at, x);
    b.fromBufferAttribute(at, y).sub(a);
    c.fromBufferAttribute(at, z).sub(a);
    b.cross(c);
    for (const v of [x, y, z]) {
      const sum = sums.get(keys[v]);
      if (sum) sum.add(b);
      else sums.set(keys[v], b.clone());
    }
  }
  const normal = geometry.attributes.normal as BufferAttribute;
  keys.forEach((key, i) => {
    a.copy(sums.get(key) ?? b.set(0, 1, 0)).normalize();
    normal.setXYZ(i, a.x, a.y, a.z);
  });
}

export type Spot = { side: number; along: number; face: number; x: number; y: number; z: number };
type SlabOptions = {
  width: number;
  depth: number;
  height: number;
  round: number;
  fine?: number; // segments along each edge
  seed: number;
  /** Moves a point. `side` is 1 on the vertical faces, `along` runs around them. */
  shape?: (p: Vector3, spot: Spot) => void;
  colour?: (p: Vector3, spot: Spot, out: Color) => void;
};

/** A hand-cut slab: rounded, never quite straight, free to be shaped further. */
export function slab({ width, depth, height, round, fine = 64, seed, shape, colour }: SlabOptions) {
  const up = Math.max(10, Math.round(fine * (height / width) * 1.6));
  const geometry = new BoxGeometry(width, height, depth, fine, up, fine);
  const at = geometry.attributes.position as BufferAttribute;
  const tint = new Float32Array(at.count * 3);
  const keys: string[] = [];
  const [p, inner, c] = [new Vector3(), new Vector3(), new Color()];
  const r = Math.min(round, height / 2 - 0.001);
  for (let i = 0; i < at.count; i++) {
    p.fromBufferAttribute(at, i);
    keys.push(`${p.x.toFixed(4)},${p.y.toFixed(4)},${p.z.toFixed(4)}`);
    const face = Math.abs(p.x) / width > Math.abs(p.z) / depth ? (p.x > 0 ? 0 : 2) : p.z > 0 ? 1 : 3;
    const spot: Spot = { side: 0, along: face % 2 ? p.x : p.z, face, x: p.x, y: p.y, z: p.z };
    inner.set(clamp(p.x, r - width / 2, width / 2 - r), clamp(p.y, r - height / 2, height / 2 - r), clamp(p.z, r - depth / 2, depth / 2 - r));
    p.sub(inner);
    if (p.lengthSq() > 0) {
      p.normalize();
      spot.side = clamp(Math.hypot(p.x, p.z), 0, 1);
      p.multiplyScalar(r);
    }
    p.add(inner);
    const wide = 1 + noise(p.x * 0.9 + seed, 0, p.z * 0.9) * 0.022;
    p.x *= wide;
    p.z *= wide;
    shape?.(p, spot);
    at.setXYZ(i, p.x, p.y, p.z);
    c.set(1, 1, 1);
    colour?.(p, spot, c);
    c.toArray(tint, i * 3);
  }
  geometry.setAttribute("color", new BufferAttribute(tint, 3));
  skin(geometry, keys);
  return geometry;
}

/** Runs of filling that have crept down the sides. [face, position, half width, length] */
export function runs(p: Vector3, spot: Spot, list: [number, number, number, number][], height: number) {
  if (spot.side < 0.3) return;
  let drop = 0;
  let belly = 0;
  for (const [face, where, half, length] of list) {
    if (face !== spot.face) continue;
    const t = Math.abs(spot.along - where) / half;
    if (t < 1.5) drop = Math.max(drop, length * 0.16 * smoothstep(1.5 - t, 0, 0.9)); // soft shoulders
    if (t >= 1) continue;
    const round = Math.sqrt(1 - t * t);
    drop = Math.max(drop, (length - half * 0.9) * smoothstep(1 - t, 0, 0.3) + half * 0.9 * round);
    belly = Math.max(belly, round);
  }
  const low = smoothstep(-spot.y / height + 0.5, 0.25, 1) * spot.side;
  p.y -= drop * low;
  const out = belly * spot.side * (0.03 + 0.05 * low);
  if (spot.face % 2) p.z += Math.sign(p.z) * out;
  else p.x += Math.sign(p.x) * out;
}

/** A small broken piece, light enough to scatter by the hundred. */
export function grit(seed: number) {
  const random = seeded(seed);
  const source = new IcosahedronGeometry(1, 1);
  source.deleteAttribute("uv");
  source.deleteAttribute("normal");
  const geometry = mergeVertices(source);
  const at = geometry.attributes.position as BufferAttribute;
  const stretch = [1, 0.55 + random() * 0.3, 0.7 + random() * 0.3];
  for (let i = 0; i < at.count; i++) {
    const k = 0.72 + random() * 0.5;
    at.setXYZ(i, at.getX(i) * k * stretch[0], at.getY(i) * k * stretch[1], at.getZ(i) * k * stretch[2]);
  }
  const flat = geometry.toNonIndexed();
  flat.computeVertexNormals();
  return flat;
}

type Grain = { scale: number; shade: number; bump: number; sugar?: number };

/** The cookie's own crumb texture on any material, projected from three sides. */
export function grainy(material: MeshPhysicalMaterial, detail: Texture, { scale, shade, bump, sugar = 0 }: Grain) {
  detail.wrapS = detail.wrapT = RepeatWrapping;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { detail: { value: detail }, grain: { value: [scale, shade, bump, sugar] } });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 crumbAt, crumbUp;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\ncrumbAt = position; crumbUp = normal;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 crumbAt, crumbUp; uniform sampler2D detail; uniform float grain[4]; uniform mat3 normalMatrix; vec3 slope;")
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        vec3 side = pow(abs(normalize(crumbUp)), vec3(5.));
        side /= side.x + side.y + side.z;
        vec3 q = crumbAt * grain[0];
        vec3 fromZ = texture2D(detail, q.xy).rgb, fromX = texture2D(detail, q.yz + .37).rgb, fromY = texture2D(detail, q.zx + .71).rgb;
        slope = vec3(0., fromX.rg - .5) * side.x + vec3(fromY.g - .5, 0., fromY.r - .5) * side.y + vec3(fromZ.rg - .5, 0.) * side.z;
        float tone = fromZ.b * side.z + fromX.b * side.x + fromY.b * side.y;
        diffuseColor.rgb *= mix(1., min(tone, .8) * 2., grain[1]);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1., .88, .68), smoothstep(.83, .95, tone) * grain[3]);`,
      )
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\nnormal = normalize(normal - (normalMatrix * slope) * grain[2]);");
  };
  return material;
}

export const place = (x: number, y: number, z: number, size: number, turn: number, out: Matrix4) => {
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  // A turn around two axes at once is plenty for crumbs
  return out.set(c * size, -s * size * 0.8, s * size * 0.6, x, s * size, c * size * 0.8, 0, y, -s * size * 0.6, 0, c * size, z, 0, 0, 0, 1);
};
