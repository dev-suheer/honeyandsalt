import type gsap from "gsap";
import { clamp, damp } from "./tracks";

/**
 * Scroll writes `target`. Position, rotation and camera chase it at slightly
 * different speeds, which is what makes the cookie feel heavy. They chase along
 * the film rather than in straight lines, so a fast flick still plays every beat.
 */
export const playhead = {
  target: 0,
  position: 0,
  rotation: 0,
  camera: 0,
  /** Set by ?p= in development: everything stands still at this point. */
  frozen: null as number | null,
  /** ?p=…&poured, also development only: caramel already on, for the still image. */
  glazed: false,
  /** The text half of the master timeline, played at the cookie's own pace. */
  text: null as gsap.core.Timeline | null,
  /** Manually chosen cookie, or null while scrolling is in control. */
  chosen: null as number | null,
  chosenAt: 0,
  /** Scrolls to a cookie on the tray. Set by the ScrollDirector. */
  seek: null as ((index: number) => void) | null,
  pointer: { x: 0, y: 0 },
};

const MAX_SPEED = 0.62; // film progress per second

function chase(from: number, to: number, stiffness: number, dt: number) {
  const step = damp(from, to, stiffness, dt) - from;
  return from + clamp(step, -MAX_SPEED * dt, MAX_SPEED * dt);
}

export function advance(dt: number) {
  const h = playhead;
  if (h.frozen !== null) {
    h.target = h.position = h.rotation = h.camera = h.frozen;
  } else {
    h.position = chase(h.position, h.target, 9, dt);
    h.rotation = chase(h.rotation, h.target, 6.5, dt);
    h.camera = chase(h.camera, h.target, 7.5, dt);
  }
  h.text?.time(h.position);
  if (h.chosen !== null && Math.abs(h.target - h.chosenAt) > 0.012) h.chosen = null;
}
