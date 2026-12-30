import { CatmullRomCurve3, Quaternion, Vector3 } from "three";
import { clamp, lerp, path, smoothstep, track, unit } from "./tracks";

/**
 * The whole film as pure functions of progress (0 to END). Nothing is stored
 * between frames, so it plays backwards, jumps and freezes without surprises.
 */
export const FOV = 35;
const TAN = Math.tan((FOV * Math.PI) / 360);
const DEG = Math.PI / 180;

export const GROUND = -27; // the baking paper
export const LAND = 0.475;
export const SWAP = 0.35; // cream becomes burgundy, hidden behind the cookie
export const END = 1.16; // the film runs from 0 to here

/** Menu order: James Dean, Bougie, XOXO, Netflix, Golden Girl. */
export const JAMES = 0;
export const BOUGIE = 1;
export const NETFLIX = 3;

type Place = { x: number; z: number; rest: number; turn: number };

/** Where each cookie lies: x, z, height of its centre, and its own turn. James Dean lands at 0, 0. */
const WIDE: Place[] = [
  { x: 0, z: 0, rest: 0.3, turn: 220 },
  { x: 1.32, z: 2.2, rest: 0.22, turn: 35 },
  { x: 2.6, z: 0, rest: 0.24, turn: -20 },
  { x: 3.92, z: 2.25, rest: 0.28, turn: 24 },
  { x: 5.2, z: 0.05, rest: 0.155, turn: 8 },
];
/** Phones get a tall tray: two, one, two. */
const TALL: Place[] = WIDE.map((place, i) => ({ ...place, ...[{ x: 0, z: 0 }, { x: 2.42, z: 0.06 }, { x: 1.21, z: 2.8 }, { x: 0, z: 5.6 }, { x: 2.42, z: 5.56 }][i] }));
export type TraySize = { x: number; z: number; width: number; depth: number };
export const layTray = (phone: boolean) => ({
  places: phone ? TALL : WIDE,
  tray: phone ? { x: 1.21, z: 2.8, width: 5, depth: 8.6 } : { x: 2.6, z: 1.12, width: 8.1, depth: 5 },
});

/** The camera's stop on the tray, 0 to 4, with a rest at every cookie. */
const stop = track([[0.56, 0], [0.665, 0], [0.7, 1], [0.852, 1], [0.888, 2], [0.94, 2], [0.975, 3], [1.028, 3], [1.063, 4], [END, 4]]);
/** Where a tap or swipe scrolls to. The Bougie Cookie stops once the caramel is poured. */
export const STOPS = [0.64, 0.85, 0.914, 1.0, 1.1];

export type Layout = {
  phone: boolean;
  width: number;
  height: number; // canvas, 100lvh
  frame: number; // the part that is always visible, 100svh
};

/** Diameter of the centre cookie in pixels. globals.css has the same rule for the still. */
export const heroPixels = (l: Layout) =>
  l.phone ? Math.min(l.width * 0.41, l.frame * 0.27) : Math.min(l.width * 0.3, l.frame * 0.46);

export type Shot = ReturnType<typeof buildShot>;

export function buildShot(l: Layout) {
  const { phone } = l;
  const { places, tray } = layTray(phone);
  const REST = places[JAMES].rest;
  const glide = new CatmullRomCurve3(places.map(({ x, z, rest }) => new Vector3(x, GROUND + rest, z)), false, "catmullrom", 0.35);
  /** Camera distance at which a cookie is this many pixels wide. */
  const away = (px: number) => l.height / (TAN * px);
  const W = l.width;
  const H = l.frame;
  const aspect = W / l.height;
  const cover = 0.66 / (TAN * Math.hypot(1, aspect));

  const eyes = away(heroPixels(l));
  const landed = phone ? away(Math.min(W * 0.58, H * 0.3)) : away(Math.min(W * 0.32, H * 0.55));
  const whole = away(phone ? Math.min((W * 0.97) / 2.8, (H * 0.8) / 4.2) : Math.min(W * 0.8, H * 1.3) / 4.05); // the full tray
  const tumbling = phone ? away(W * 0.62) : away(H * 0.5);

  // Camera around its subject: yaw, pitch (degrees) and log distance.
  const lens = path([
    [0, 0, 0, Math.log(eyes)],
    [0.12, 0, 0, Math.log(eyes * 0.97)],
    [0.18, phone ? 3 : 7, 4, Math.log(eyes * (phone ? 0.97 : 0.9))],
    [0.225, phone ? 6 : 14, 26, Math.log((eyes + tumbling) / 2)],
    [0.28, phone ? -8 : -16, 54, Math.log(tumbling)],
    [0.32, -6, 38, Math.log(tumbling * 0.62)],
    [0.343, 0, 24, Math.log(cover)],
    [0.357, 0, 22, Math.log(cover)],
    [0.385, phone ? 5 : 12, 26, Math.log(tumbling * 0.8)],
    [0.42, phone ? 6 : 16, 30, Math.log(tumbling * (phone ? 0.88 : 1.02))],
    [LAND, 0, phone ? 46 : 40, Math.log(landed * 1.15)],
    [0.496, 0, phone ? 62 : 45, Math.log(lerp(landed, whole, 0.55))],
    [0.518, 0, phone ? 76 : 50, Math.log(whole)],
    [0.558, 0, phone ? 76 : 50, Math.log(whole)],
    [0.6, -5, phone ? 47 : 41, Math.log(landed * 1.02)],
    [0.78, 5, phone ? 47 : 40, Math.log(landed * 0.94)],
    [0.914, -5, phone ? 49 : 43, Math.log(landed)],
    [1, 4, phone ? 47 : 40, Math.log(landed * 0.96)],
    [END, -4, phone ? 49 : 43, Math.log(landed)],
  ]);

  // Where the subject sits on screen, as a fraction of the visible frame.
  const sx = phone ? () => 0.5 : track([[0.55, 0.5], [0.6, 0.275], [END, 0.275]]);
  const sy = phone
    ? track([[0, 0.285], [0.125, 0.285], [0.175, 0.41], [0.28, 0.5], [0.42, 0.46], [LAND, 0.42], [0.515, 0.535], [0.558, 0.535], [0.6, 0.26], [END, 0.26]])
    : track([[0, 0.36], [0.125, 0.36], [0.175, 0.45], [0.28, 0.5], [0.42, 0.48], [LAND, 0.55], [0.54, 0.52], [0.6, 0.55], [END, 0.55]]);

  // James Dean Day Dream: leans over slowly, lets go, falls, lands.
  const fall = path([
    [0.12, 0, 0, 0],
    [0.15, 0, -0.03, 0.05],
    [0.17, -0.01, -0.1, 0.16],
    [0.186, -0.02, -0.2, 0.25], // lets go
    [0.205, -0.03, -1.3, 0.4],
    [0.23, 0.1, -4.6, 0.7],
    [0.28, 0.35, -10.5, 0.5],
    [0.35, -0.35, -16, 0.2],
    [0.4, 0.2, -20.2, -0.15],
    [0.44, 0.05, -23.4, 0],
    [LAND, 0, GROUND + REST, 0],
  ]);
  // The camera reaches the landing spot first and lets the cookie slam into frame.
  const lead = track([[0.4, 0], [0.42, 0.25], [0.445, 0.9], [0.46, 0.85], [LAND, 0]]);
  const follow = track([[0.178, 0], [0.2, 0.3], [0.225, 0.8], [0.25, 1]]);

  const rx = track([[0.115, -30], [0.145, -18], [0.17, 6], [0.186, 28], [0.21, 72], [0.25, 175], [0.3, 285], [0.35, 337], [0.4, 440], [LAND, 630]]);
  const ry = track([[0.18, 0], [0.22, phone ? 14 : 24], [0.28, phone ? -30 : -52], [0.35, 0], [0.4, phone ? 24 : 42], [0.45, 8], [LAND, 0]]);
  const rz = track([[0.16, -75], [0.21, -62], [0.28, 0], [0.35, 70], [0.42, 150], [LAND, 212], [0.5, 218], [0.55, 220]]);

  const v = new Vector3();
  const v2 = new Vector3();
  const q = new Quaternion();
  const X = new Vector3(1, 0, 0);
  const Y = new Vector3(0, 1, 0);
  const Z = new Vector3(0, 0, 1);

  const heroPosition = (p: number, out: Vector3) => {
    if (p < LAND) return fall(Math.max(p, 0.12), out);
    out.set(0, GROUND + REST, 0);
    // One small bounce
    const b = unit(p, LAND, LAND + 0.018);
    out.y += 0.34 * 4 * b * (1 - b);
    return out;
  };

  return {
    layout: l,
    places,
    tray,
    cover,

    camera(p: number, pFollow: number, focus: Vector3, position: Vector3, target: Vector3) {
      heroPosition(pFollow, v);
      const f = follow(pFollow);
      target.set(v.x * f, v.y * f - lead(pFollow) * (phone ? 1.25 : 1), v.z * f);
      if (pFollow >= LAND) {
        // Pull back to the whole tray, then glide from cookie to cookie
        target.copy(focus);
        const all = smoothstep(p, LAND, 0.515) * (1 - smoothstep(p, 0.555, 0.6));
        target.x = lerp(target.x, tray.x, all);
        target.z = lerp(target.z, tray.z, all);
      }
      lens(p, v2);
      const [yaw, pitch, d] = [v2.x * DEG, v2.y * DEG, Math.exp(v2.z)];
      position.set(
        target.x + Math.sin(yaw) * Math.cos(pitch) * d,
        target.y + Math.sin(pitch) * d,
        target.z + Math.cos(yaw) * Math.cos(pitch) * d,
      );
      return { x: sx(p), y: sy(p) };
    },

    heroPosition,

    /** `pCam` keeps the cookie square to the lens for as long as it hides the view. */
    heroRotation(p: number, pCam: number, camera: Quaternion, out: Quaternion) {
      out.setFromAxisAngle(X, rx(p) * DEG);
      out.multiply(q.setFromAxisAngle(Y, ry(p) * DEG));
      out.multiply(q.setFromAxisAngle(Z, rz(p) * DEG));

      const w = smoothstep(pCam, 0.318, 0.338) * (1 - smoothstep(pCam, 0.362, 0.385));
      if (w > 0) out.slerp(q.setFromAxisAngle(Z, rz(p) * DEG).premultiply(camera), w);

      // Settles like a dropped coin: the tilt shrinks while it circles ever faster
      if (p > LAND) {
        const t = unit(p, LAND + 0.012, 0.535);
        const tilt = 0.1 * (1 - t) ** 1.6 * smoothstep(p, LAND, LAND + 0.012);
        const around = 2.2 + 8 * t ** 1.7;
        out.premultiply(q.setFromAxisAngle(v.set(Math.cos(around), 0, Math.sin(around)), tilt));
      }
      return out;
    },

    /** How far the edge lifts the centre during the coin wobble. */
    wobbleLift(p: number) {
      if (p <= LAND) return 0;
      const t = unit(p, LAND + 0.012, 0.535);
      return 0.085 * (1 - t) ** 1.6 * smoothstep(p, LAND, LAND + 0.012);
    },

    /** The two side cookies: behind the centre one, then up and out of frame. */
    side(p: number, which: -1 | 1, position: Vector3, out: Quaternion) {
      const look = smoothstep(p, 0.165, 0.2);
      const gone = smoothstep(p, which < 0 ? 0.195 : 0.188, which < 0 ? 0.262 : 0.252);
      position.set(which * (1.42 + gone * 0.5), 0.1 + gone * gone * 6.8, -0.95 - gone * 0.4);
      out.setFromAxisAngle(Y, -which * (0.12 + look * 0.25));
      out.multiply(q.setFromAxisAngle(X, (which < 0 ? -0.62 : -0.68) + look * 0.4 - gone * 0.5));
      out.multiply(q.setFromAxisAngle(Z, which < 0 ? 0.6 : 0.12));
      return gone < 1;
    },

    /** The point on the tray the camera glides past. */
    focus(p: number, out: Vector3) {
      glide.getPoint(stop(p) / (places.length - 1), out);
      return out;
    },
  };
}

export const activeAt = (p: number) => (p < 0.59 ? -1 : Math.round(stop(p)));

/** 0 to 1 while the caramel is poured. */
export const pourAt = (p: number) => clamp((p - 0.7) / 0.145, 0, 1);
