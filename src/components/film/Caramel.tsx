"use client";

import { useMemo, useRef, type RefObject } from "react";
import { useFrame, useLoader } from "@react-three/fiber";
import { BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, FileLoader, Mesh, MeshPhysicalMaterial } from "three";
import { clamp, lerp, smoothstep, unit } from "./tracks";

/** Matches scripts/build-cookies.mjs: [radius, height] along each angle. */
const ANGLES = 128;
const STEPS = 64;

/** Uneven fingers that run over the edge: angle, half width, length, when it starts. */
const DRIPS = [
  [0.35, 0.1, 0.2, 0.52],
  [1.12, 0.13, 0.34, 0.42],
  [1.55, 0.08, 0.14, 0.62],
  [2.18, 0.115, 0.27, 0.48],
  [2.75, 0.09, 0.38, 0.55],
  [3.6, 0.14, 0.24, 0.45],
  [4.25, 0.09, 0.33, 0.58],
  [4.9, 0.12, 0.18, 0.5],
  [5.65, 0.1, 0.3, 0.46],
];

const TAU = Math.PI * 2;
const ripple = (a: number) => Math.sin(a * 3 + 1) * 0.5 + Math.sin(a * 5 + 2.4) * 0.3 + Math.sin(a * 11 + 0.7) * 0.2;

function grid(rows: number, columns: number, inward = false) {
  const geometry = new BufferGeometry();
  const count = rows * columns;
  for (const [name, size] of [["position", 3], ["normal", 3], ["color", 3]] as const) {
    geometry.setAttribute(name, new BufferAttribute(new Float32Array(count * size), size).setUsage(DynamicDrawUsage));
  }
  const index: number[] = [];
  for (let i = 0; i < rows; i++) {
    const next = (i + 1) % rows; // rows go round, columns go along
    for (let k = 0; k < columns - 1; k++) {
      const [a, b, c, d] = [i * columns + k, i * columns + k + 1, next * columns + k, next * columns + k + 1];
      if (inward) index.push(a, c, b, b, c, d);
      else index.push(a, b, c, b, d, c);
    }
  }
  geometry.setIndex(index);
  return geometry;
}

/** Smooth normals straight from neighbouring points, so it shades like liquid. */
function shade(geometry: BufferGeometry, rows: number, columns: number, round: boolean) {
  const p = geometry.attributes.position.array as Float32Array;
  const n = geometry.attributes.normal.array as Float32Array;
  for (let i = 0; i < rows; i++) {
    for (let k = 0; k < columns; k++) {
      const at = (i * columns + k) * 3;
      // Close to the centre the rows crowd together: compare points further
      // apart, or tiny rounding errors turn into a starburst of creases.
      const step = round ? clamp(Math.round((rows * 0.035) / (TAU * Math.hypot(p[at], p[at + 1]) + 0.001)), 1, rows >> 2) : 1;
      const up = ((i + step) % rows) * columns;
      const down = ((i + rows - step) % rows) * columns;
      const a = (i * columns + Math.min(columns - 1, k + 1)) * 3;
      const b = (i * columns + Math.max(0, k - 1)) * 3;
      const c = (up + k) * 3;
      const d = (down + k) * 3;
      const [ux, uy, uz] = [p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2]];
      const [vx, vy, vz] = [p[c] - p[d], p[c + 1] - p[d + 1], p[c + 2] - p[d + 2]];
      const [x, y, z] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
      const length = Math.hypot(x, y, z);
      if (length > 1e-9) {
        n[at] = x / length;
        n[at + 1] = y / length;
        n[at + 2] = z / length;
      } else {
        n[at] = n[at + 1] = 0;
        n[at + 2] = 1;
      }
    }
  }
}

/** The pool: a copy of the cookie's surface, pushed out along its normals. */
function buildCoat(file: ArrayBuffer, rows: number, columns: number) {
  const raw = new Int16Array(file);
  const sample = (angle: number, t: number, c: number) => {
    const i = (angle / TAU) * ANGLES;
    const k = clamp(t, 0, 1) * (STEPS - 1);
    const [i0, k0] = [Math.floor(i), Math.min(STEPS - 2, Math.floor(k))];
    const get = (x: number, y: number) => raw[((x % ANGLES) * STEPS + y) * 2 + c] / 20000;
    return lerp(lerp(get(i0, k0), get(i0, k0 + 1), k - k0), lerp(get(i0 + 1, k0), get(i0 + 1, k0 + 1), k - k0), i - i0);
  };
  const size = rows * columns;
  const base = new Float32Array(size * 2);
  const out = new Float32Array(size * 2);
  const along = new Float32Array(size);
  const rim = new Float32Array(rows);
  const end = new Float32Array(rows);
  for (let i = 0; i < rows; i++) {
    const angle = (i / rows) * TAU;
    let length = 0;
    for (let k = 0; k < columns; k++) {
      const t = k / (columns - 1);
      const at = i * columns + k;
      base[at * 2] = sample(angle, t, 0);
      base[at * 2 + 1] = sample(angle, t, 1);
      if (k) length += Math.hypot(base[at * 2] - base[at * 2 - 2], base[at * 2 + 1] - base[at * 2 - 1]);
      along[at] = length;
      const [r0, r1] = [sample(angle, t - 0.03, 0), sample(angle, t + 0.03, 0)];
      const [z0, z1] = [sample(angle, t - 0.03, 1), sample(angle, t + 0.03, 1)];
      const l = Math.hypot(r1 - r0, z1 - z0) || 1;
      out[at * 2] = -(z1 - z0) / l;
      out[at * 2 + 1] = (r1 - r0) / l;
      if (!rim[i] && out[at * 2] > 0.62) rim[i] = length;
    }
    end[i] = length;
  }
  // Push outwards in directions that agree with their neighbours
  for (let pass = 0; pass < 10; pass++) {
    const copy = out.slice();
    for (let i = 0; i < rows; i++) {
      const [up, down] = [((i + 1) % rows) * columns, ((i + rows - 1) % rows) * columns];
      for (let k = 0; k < columns; k++) {
        for (const c of [0, 1]) {
          out[(i * columns + k) * 2 + c] = copy[(i * columns + k) * 2 + c] * 0.4 + (copy[(up + k) * 2 + c] + copy[(down + k) * 2 + c]) * 0.3;
        }
      }
    }
  }
  // The shoulder is found one direction at a time, so even out the jumps
  for (const line of [rim, end]) {
    for (let pass = 0; pass < rows / 6; pass++) {
      const copy = line.slice();
      for (let i = 0; i < rows; i++) line[i] = (copy[(i + 1) % rows] + copy[i] * 2 + copy[(i + rows - 1) % rows]) / 4;
    }
  }
  return { base, out, along, rim, end, thick: new Float32Array(size), spare: new Float32Array(size) };
}

function pourCoat(geometry: BufferGeometry, coat: ReturnType<typeof buildCoat>, amount: number, rows: number, columns: number, front: Float32Array, finger: Float32Array) {
  const p = geometry.attributes.position.array as Float32Array;
  const colour = geometry.attributes.color.array as Float32Array;
  const spread = unit(amount, 0.09, 0.66);
  // Touches down as a small round puddle, never as a sliver
  const reach = 0.13 + 0.87 * (1 - (1 - spread) ** 1.7);
  const size = rows * columns;
  let height = coat.thick;
  let next = coat.spare;
  const flowing = smoothstep(amount, 0.09, 0.15) * (1 - smoothstep(amount, 0.74, 0.96));
  const drop = unit(amount, 0.93, 1);

  for (let i = 0; i < rows; i++) {
    const a = (i / rows) * TAU;
    // Some directions run ahead of others, then most of them catch up
    const lag = 1 + ripple(a) * 0.32 * smoothstep(spread, 0, 0.25) * (1 - spread * 0.75);
    let f = coat.rim[i] * (0.95 + ripple(a + 2) * 0.075) * reach ** Math.max(0.4, lag);
    let weight = 0;
    for (const [angle, width, length, start] of DRIPS) {
      const d = Math.abs(((a - angle + Math.PI * 3) % TAU) - Math.PI) / (width * 1.3);
      if (d > 3) continue;
      const shape = Math.exp(-(d ** 6)) * 0.86 + Math.exp(-d * d * 0.6) * 0.14;
      const go = unit(amount, start, start + 0.44);
      f += length * shape * (1 - (1 - go) ** 2.2);
      weight = Math.max(weight, shape * smoothstep(go, 0, 0.5));
    }
    front[i] = Math.min(f, coat.end[i] * 0.985);
    finger[i] = weight;
  }

  for (let i = 0; i < rows; i++) {
    const a = (i / rows) * TAU;
    const slope = ((front[(i + 1) % rows] - front[(i + rows - 1) % rows]) / (2 * TAU)) * rows;
    const uneven = ripple(a * 2 + 1) * 0.008;
    for (let k = 0; k < columns; k++) {
      const at = i * columns + k;
      const s = coat.along[at];
      const r = coat.base[at * 2];
      // Distance to the edge of the pool, measured square to that edge
      const gap = front[i] - s;
      const d = gap / lerp(Math.hypot(1, slope / Math.max(0.25, r)), 1, smoothstep(gap, 0.04, 0.3));
      let thick = 0;
      if (d > 0) {
        const lip = Math.min(1, d / 0.1);
        thick = (0.052 + uneven * smoothstep(r, 0.3, 0.7)) * (1 - (1 - lip) ** 2) ** 0.62;
        thick += 0.02 * Math.exp(-(((d - 0.1) / 0.075) ** 2)); // surface tension piles up at the edge
        thick += 0.035 * finger[i] * Math.exp(-(((d - 0.075) / 0.06) ** 2)); // heavy tip of a drip
        // Rope folding onto itself under the stream, then relaxing flat
        const fold = Math.sin(s * 46 - a + amount * 70) * 0.5 + 0.5;
        thick += flowing * lip * Math.exp(-((s / 0.2) ** 2)) * (0.055 + 0.04 * fold);
        thick += Math.sin(drop * 9 - s * 16) * 0.014 * drop * (1 - drop) * 4 * Math.exp(-s * 3) * lip;
      }
      height[at] = thick;
    }
  }

  // Liquid has no creases: even out the thickness between neighbours
  for (let pass = 0; pass < 6; pass++) {
    for (let at = 0; at < size; at++) {
      const k = at % columns;
      const row = at - k;
      if (height[at] === 0 || k === 0) next[at] = height[at];
      else {
        const [up, down] = [height[((row + columns) % size) + k], height[((row - columns + size) % size) + k]];
        const [a, b] = [height[at - 1], height[Math.min(at + 1, row + columns - 1)]];
        next[at] = height[at] * 0.4 + (up + down) * 0.2 + (a + b) * 0.1;
      }
    }
    [height, next] = [next, height];
  }

  for (let i = 0; i < rows; i++) {
    const a = (i / rows) * TAU;
    const [cos, sin] = [Math.cos(a), Math.sin(a)];
    let past = 0; // points beyond the edge of the pool
    for (let k = 0; k < columns; k++) {
      const at = i * columns + k;
      let r = coat.base[at * 2];
      let z = coat.base[at * 2 + 1];
      let normal = at * 2;
      let thick = height[at];
      if (coat.along[at] > front[i] && k) {
        // Stop exactly at the edge, then tuck the rest straight into the dough
        past++;
        const edge = at - past;
        const f = clamp((front[i] - coat.along[edge]) / (coat.along[edge + 1] - coat.along[edge]), 0, 1);
        normal = edge * 2;
        r = lerp(coat.base[edge * 2], coat.base[edge * 2 + 2], f);
        z = lerp(coat.base[edge * 2 + 1], coat.base[edge * 2 + 3], f);
        thick = past === 1 ? 0 : -0.13;
      }
      const radius = r + coat.out[normal] * thick;
      p[at * 3] = cos * radius;
      p[at * 3 + 1] = sin * radius;
      p[at * 3 + 2] = z + coat.out[normal + 1] * thick;
      // Thin caramel glows, thick caramel goes deep
      const deep = smoothstep(thick, 0.012, 0.085);
      colour[at * 3] = lerp(1.5, 0.9, deep);
      colour[at * 3 + 1] = lerp(1.7, 0.8, deep);
      colour[at * 3 + 2] = lerp(1.6, 0.6, deep);
    }
  }
  shade(geometry, rows, columns, true);
  for (const name of ["position", "normal", "color"]) geometry.attributes[name].needsUpdate = true;
}

const AROUND = 20;
const ALONG = 72;
const TOP = 4.6;

/** The falling stream: arrives, wavers where it lands, thins and lets go. */
function pourStream(geometry: BufferGeometry, amount: number, surface: number) {
  const p = geometry.attributes.position.array as Float32Array;
  const c = geometry.attributes.color.array as Float32Array;
  const head = TOP * (1 - unit(amount, 0, 0.1)) ** 1 * (1 - unit(amount, 0, 0.1) * 0.35);
  const tail = TOP * (1 - unit(amount, 0.78, 0.89) ** 1.8);
  const thin = 1 - 0.68 * smoothstep(amount, 0.62, 0.8);
  const bottom = Math.min(head, TOP);
  const top = Math.max(bottom + 0.001, tail);
  for (let k = 0; k < ALONG; k++) {
    // More rings near the cookie, where the shape changes most
    const t = (k / (ALONG - 1)) ** 1.8;
    const y = lerp(bottom, top, t);
    const ends = Math.sqrt(1 - (1 - clamp((y - bottom) / 0.11, 0, 1)) ** 2) * Math.sqrt(clamp((top - y) / (tail < TOP ? 0.5 : 0.001), 0, 1));
    const landed = amount > 0.1 ? 1 : 0;
    let radius = (0.05 + 0.055 * Math.sqrt(y / TOP)) * thin * (1 + 0.06 * Math.sin(y * 3.1 + amount * 60) + 0.03 * Math.sin(y * 8 + amount * 110));
    radius *= landed ? Math.sqrt(clamp((top - y) / 0.4, 0, 1)) : ends;
    if (!landed) radius *= 1 + 0.4 * Math.exp(-(((y - bottom - 0.12) / 0.16) ** 2));
    radius += landed * 0.07 * thin * Math.exp(-y / 0.045);
    const waver = landed * 0.055 * Math.exp(-y / 0.3) * (1 - Math.exp(-y / 0.05));
    const x0 = Math.cos(amount * 75) * waver;
    const y0 = Math.sin(amount * 75) * waver;
    for (let i = 0; i < AROUND; i++) {
      const a = (i / AROUND) * TAU;
      const at = (i * ALONG + k) * 3;
      // Slightly flat and slowly twisting, like a ribbon off a spoon
      const flat = 1 + 0.16 * Math.cos(2 * a + y * 1.7 + amount * 14);
      p[at] = x0 + Math.cos(a) * radius * flat;
      p[at + 1] = y0 + Math.sin(a) * radius * flat;
      p[at + 2] = surface + y - 0.01;
      const deep = smoothstep(radius, 0.02, 0.09);
      c[at] = lerp(1.25, 0.95, deep);
      c[at + 1] = lerp(1.5, 0.86, deep);
      c[at + 2] = lerp(1.5, 0.7, deep);
    }
  }
  shade(geometry, AROUND, ALONG, false);
  const n = geometry.attributes.normal.array as Float32Array;
  for (let i = 0; i < n.length; i++) n[i] = -n[i];
  for (const name of ["position", "normal", "color"]) geometry.attributes[name].needsUpdate = true;
  return top - bottom > 0.02;
}

const AMBER = new Color("#763a05");
const GLOW = 0.2;
function dim(mesh: Mesh, light: number) {
  const m = mesh.material as MeshPhysicalMaterial;
  m.color.copy(AMBER).multiplyScalar(light);
  m.emissiveIntensity = GLOW * light;
  m.envMapIntensity = 1.7 * light;
}

export function Caramel({ amount, light, phone }: { amount: RefObject<number>; light: RefObject<number>; phone: boolean }) {
  const file = useLoader(FileLoader, "/models/caramel-profile.bin", (loader) => loader.setResponseType("arraybuffer")) as ArrayBuffer;
  const rows = phone ? 224 : 320;
  const columns = phone ? 64 : 88;
  const parts = useMemo(() => {
    const coat = buildCoat(file, rows, columns);
    return { coat, pool: grid(rows, columns), stream: grid(AROUND, ALONG, true), front: new Float32Array(rows), finger: new Float32Array(rows) };
  }, [file, rows, columns]);
  const material = useMemo(
    () =>
      new MeshPhysicalMaterial({
        color: new Color("#763a05"),
        vertexColors: true,
        roughness: 0.5,
        specularIntensity: 0.15, // only the wet surface reflects, never the body
        metalness: 0,
        ior: 1.48,
        clearcoat: 0.28,
        clearcoatRoughness: 0.2,
        envMapIntensity: 1.7,
        emissive: new Color("#6a3a04"), // light travelling through the sugar
        emissiveIntensity: GLOW,
      }),
    [],
  );
  const pool = useRef<Mesh>(null);
  const stream = useRef<Mesh>(null);
  const drop = useRef<Mesh>(null);
  const last = useRef(-1);

  useFrame(() => {
    dim(pool.current!, light.current);
    const q = amount.current;
    if (q === last.current) return;
    last.current = q;
    const surface = parts.coat.base[1];
    pool.current!.visible = q > 0.1;
    stream.current!.visible = q > 0 && q < 0.885;
    if (q > 0.1) pourCoat(parts.pool, parts.coat, q, rows, columns, parts.front, parts.finger);
    if (stream.current!.visible) stream.current!.visible = pourStream(parts.stream, q, surface);
    // One last drop
    const fall = unit(q, 0.86, 0.94);
    drop.current!.visible = fall > 0 && fall < 1;
    drop.current!.position.set(0.01, 0, surface + TOP * (1 - fall ** 1.7));
    drop.current!.scale.set(0.055, 0.055, 0.085);
  });

  return (
    <>
      <mesh ref={pool} geometry={parts.pool} material={material} visible={false} frustumCulled={false} castShadow />
      <mesh ref={stream} geometry={parts.stream} material={material} visible={false} frustumCulled={false} />
      <mesh ref={drop} visible={false}>
        <sphereGeometry args={[1, 24, 16]} />
        <meshPhysicalMaterial color="#8d4a12" roughness={0.2} clearcoat={1} clearcoatRoughness={0.14} />
      </mesh>
    </>
  );
}
