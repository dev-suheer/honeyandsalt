import { BufferAttribute, Color, PlaneGeometry, type BufferGeometry } from "three";
import { clamp, smoothstep } from "../film/tracks";
import { noise, runs, slab } from "./bake";

/** Everything here is slow and pure, and runs in a worker while the page scrolls on. */
export const SIZE = 2.3;
/** Bottom to top: how thick each part is. Index 1 to 5 are the five named layers, from Biscoff up. */
export const PARTS = [0.44, 0.13, 0.16, 0.12, 0.13, 0.2, 0.36];

/** Edges droop a little further than the middle. */
export const sag = (x: number, z: number, amount: number) => amount * (Math.max(Math.abs(x), Math.abs(z)) / (SIZE / 2)) ** 3 * (0.75 + noise(x * 1.3, 3, z * 1.3) * 0.5);

function cake(height: number, seed: number) {
  return slab({
    width: SIZE, depth: SIZE, height, round: 0.05, fine: 96, seed,
    shape: (p, { side }) => {
      // Torn by a knife dragged through something fudgy
      const rough = noise(p.x * 3 + seed, p.y * 5, p.z * 3) * 0.045 + noise(p.x * 9 + seed, p.y * 14, p.z * 9) * 0.028 + noise(p.x * 21, p.y * 26 + seed, p.z * 21) * 0.014;
      const pit = Math.max(0, noise(p.x * 7 + seed, p.y * 10, p.z * 7 + 4) - 0.35) * 0.16;
      const k = 1 + ((rough - pit) * side) / (SIZE / 2);
      p.x *= k;
      p.z *= k;
      p.y += (1 - side) * noise(p.x * 4, seed, p.z * 4) * 0.03;
    },
    colour: (p, { side }, out) => {
      const n = noise(p.x * 5 + seed, p.y * 8, p.z * 5);
      out.set("#2b130b").lerp(TMP.set("#4a2413"), clamp(0.35 + n * 0.6 + (1 - side) * 0.1, 0, 1));
    },
  });
}
const TMP = new Color();

/** The thin, shiny, crackled skin on top of a good brownie. */
function crackle() {
  const n = 190;
  const geometry = new PlaneGeometry(SIZE - 0.01, SIZE - 0.01, n, n).rotateX(-Math.PI / 2);
  const at = geometry.attributes.position as BufferAttribute;
  const tint = new Float32Array(at.count * 3);
  for (let i = 0; i < at.count; i++) {
    const [x, z] = [at.getX(i), at.getZ(i)];
    const [wx, wz] = [x + noise(x * 2.2, 1, z * 2.2) * 0.2, z + noise(x * 2.2, 7, z * 2.2) * 0.2];
    // Wrinkles: thin raised folds where the skin has dried and shrunk
    const patch = smoothstep(noise(x * 1.3 + 9, 6, z * 1.3), -0.35, 0.3);
    const fold = 1 - Math.abs(noise(wx * 2.6 + 5.3, 2, wz * 3.4)) * 5;
    const fine = 1 - Math.abs(noise(wx * 8 + 2, 5, wz * 6.5)) * 4;
    const ridge = Math.max(0, fold) ** 1.5 * 0.8 * patch + Math.max(0, fine) ** 1.5 * 0.42 * (0.3 + patch);
    const split = Math.exp(-((noise(wx * 2.7 + 14, 9, wz * 2.3) / 0.035) ** 2)) * smoothstep(noise(x * 1.9 + 3, 11, z * 1.9), 0, 0.35);
    const edge = Math.max(Math.abs(x), Math.abs(z)) / (SIZE / 2);
    const ragged = smoothstep(edge + noise(x * 6, 4, z * 6) * 0.03, 0.95, 1.01);
    at.setY(i, 0.075 + ridge * 0.05 + noise(x * 1.6, 3, z * 1.6) * 0.03 - split * 0.05 - ragged * 0.12);
    const c = TMP.set("#4b2c1e").lerp(new Color("#6d4632"), clamp(ridge * 0.9, 0, 1)).lerp(new Color("#1f0d08"), clamp(split * 0.8 + ragged * 0.6, 0, 1));
    c.toArray(tint, i * 3);
  }
  geometry.setAttribute("color", new BufferAttribute(tint, 3));
  geometry.computeVertexNormals();
  return geometry;
}

const PEANUT: [number, number, number, number][] = [[0, 0.5, 0.2, 0.05], [1, -0.5, 0.24, 0.06], [2, 0.1, 0.2, 0.05], [3, 0.3, 0.2, 0.05]];
const NUTELLA: [number, number, number, number][] = [[1, -0.78, 0.1, 0.24], [1, -0.18, 0.13, 0.36], [1, 0.5, 0.11, 0.2], [0, 0.62, 0.12, 0.3], [0, -0.1, 0.1, 0.18], [0, -0.7, 0.12, 0.34], [2, 0.3, 0.12, 0.3], [2, -0.5, 0.1, 0.2], [3, 0.1, 0.12, 0.28], [3, -0.7, 0.1, 0.2]];
const CARAMEL: [number, number, number, number][] = [[1, -0.5, 0.1, 0.42], [1, 0.16, 0.12, 0.28], [1, 0.82, 0.09, 0.46], [0, 0.3, 0.11, 0.46], [0, -0.42, 0.1, 0.24], [2, 0, 0.12, 0.4], [2, 0.7, 0.1, 0.24], [3, 0.5, 0.12, 0.36], [3, -0.3, 0.1, 0.26]];

const filling = (height: number, seed: number, droop: number, list: [number, number, number, number][], ripple: number) =>
  slab({
    width: SIZE + 0.03, depth: SIZE + 0.03, height, round: height * 0.48, fine: 116, seed,
    shape: (p, spot) => {
      const wavy = 1 + (noise(spot.along * 2.1 + spot.face * 9 + seed, 0, 0) * 0.045 + noise(spot.along * 6 + spot.face * 5 + seed, 3, 0) * 0.014) * spot.side;
      p.x *= wavy;
      p.z *= wavy;
      p.y += (1 - spot.side) * (noise(p.x * 2.2 + seed, 1, p.z * 2.2) * ripple + Math.sin(p.x * 5 + noise(p.x, seed, p.z * 2) * 4) * ripple * 0.35);
      p.y -= sag(p.x, p.z, droop);
      runs(p, spot, list, height);
    },
    // Deeper where it is thick, lighter where it runs thin
    colour: (p, spot, out) => out.setScalar(0.74 + 0.26 * spot.side + noise(p.x * 1.7 + seed, 2, p.z * 1.7) * 0.12),
  });


/** One slice of a layer cake: light sponge, cream, berry compote. */
export const CAKE = [0.3, 0.09, 0.07, 0.3, 0.13];
const berry: [number, number, number, number][] = [[1, -0.3, 0.09, 0.07], [1, 0.35, 0.1, 0.11], [0, 0.1, 0.1, 0.08]];
const icing: [number, number, number, number][] = [[1, -0.5, 0.1, 0.14], [1, 0.05, 0.08, 0.08], [0, -0.1, 0.1, 0.13]];

function slice(i: number) {
  const height = CAKE[i];
  const sponge = i === 0 || i === 3;
  return slab({
    width: 1.5, depth: 0.95, height, round: sponge ? 0.025 : height * 0.48, fine: 56, seed: 80 + i,
    shape: (p, spot) => {
      if (sponge) {
        const k = 1 + (noise(p.x * 9 + i, p.y * 12, p.z * 9) * 0.02 + noise(p.x * 24, p.y * 24 + i, p.z * 24) * 0.012) * spot.side;
        p.x *= k;
        p.z *= k;
      } else {
        p.y += (1 - spot.side) * noise(p.x * 4 + i, 1, p.z * 4) * height * 0.22;
        if (i === 2) runs(p, spot, berry, height);
        if (i === 4) runs(p, spot, icing, height);
      }
    },
    colour: (p, spot, out) => {
      if (sponge) out.set("#d79a4e").lerp(TMP.set("#f0c680"), clamp(0.55 + noise(p.x * 7, p.y * 9 + i, p.z * 7) * 0.6, 0, 1));
    },
  });
}

/** Baking paper pressed into the box: flat floor, soft corners, a wavy edge above the rim. */
export const BOX = { width: 3.5, depth: 2.9, height: 1.08, card: 0.05 };
function lining() {
  const n = 110;
  const [hw, hd] = [BOX.width / 2 - 0.09, BOX.depth / 2 - 0.09];
  const over = BOX.height + 0.08;
  const geometry = new PlaneGeometry(2, 2, n, n).rotateX(-Math.PI / 2);
  const at = geometry.attributes.position as BufferAttribute;
  for (let i = 0; i < at.count; i++) {
    const [u, v] = [at.getX(i) * (hw + over), at.getZ(i) * (hd + over)];
    const [ex, ez] = [Math.max(0, Math.abs(u) - hw), Math.max(0, Math.abs(v) - hd)];
    const up = Math.max(ex, ez);
    const crease = noise(u * 3, 2, v * 3) * 0.045 + Math.abs(noise(u * 1.7, 6, v * 1.7)) * 0.06;
    const wave = Math.sin((ex > ez ? v : u) * 6 + noise(u, 4, v) * 2) * 0.03 * Math.min(1, up);
    const inside = Math.min(1, up * 3);
    at.setXYZ(
      i,
      Math.sign(u) * (Math.min(Math.abs(u), hw) - (crease + Math.abs(wave)) * inside * (ex > 0 ? 1 : 0)),
      0.09 + up + crease * (1 - inside) * 0.7 + (up > BOX.height * 0.9 ? noise(u * 2, 9, v * 2) * 0.07 : 0),
      Math.sign(v) * (Math.min(Math.abs(v), hd) - (crease + Math.abs(wave)) * inside * (ez > 0 ? 1 : 0)),
    );
  }
  geometry.computeVertexNormals();
  return geometry;
}

export type Dish = "brownie" | "treats";
export const recipes: Record<Dish, () => Record<string, BufferGeometry>> = {
  brownie: () => ({
    base: cake(PARTS[0], 3),
    cap: cake(PARTS[6], 14),
    top: crackle(),
    peanut: filling(PARTS[5], 21, 0.09, PEANUT, 0.06),
    nutella: filling(PARTS[4], 32, 0.07, NUTELLA, 0.018),
    caramel: filling(PARTS[3], 43, 0.08, CARAMEL, 0.02),
    oreo: filling(PARTS[2] * 0.7, 54, 0.05, [], 0.03),
    spread: filling(PARTS[1], 65, 0.06, PEANUT, 0.02),
  }),
  treats: () => ({ lining: lining(), ...Object.fromEntries(CAKE.map((_, i) => [`cake${i}`, slice(i)])) }),
};
