import { CatmullRomCurve3, MathUtils, Vector3 } from "three";

export const { clamp, lerp, smoothstep, damp } = MathUtils;
export const unit = (p: number, from: number, to: number) => clamp((p - from) / (to - from), 0, 1);

/**
 * Smooth value over progress: a Catmull-Rom style curve through [time, value]
 * keys that never overshoots a key (Fritsch-Carlson), so speed is continuous.
 */
export function track(keys: [number, number][]) {
  const n = keys.length;
  const slope: number[] = [];
  for (let i = 0; i < n - 1; i++) slope.push((keys[i + 1][1] - keys[i][1]) / (keys[i + 1][0] - keys[i][0]));
  const m = keys.map((_, i) => {
    if (i === 0) return slope[0];
    if (i === n - 1) return slope[n - 2];
    const [a, b] = [slope[i - 1], slope[i]];
    return a * b <= 0 ? 0 : (3 * a * b) / (a + b + Math.max(a, b, -a, -b) * Math.sign(a));
  });
  return (t: number) => {
    if (t <= keys[0][0]) return keys[0][1];
    if (t >= keys[n - 1][0]) return keys[n - 1][1];
    let i = 0;
    while (t > keys[i + 1][0]) i++;
    const h = keys[i + 1][0] - keys[i][0];
    const s = (t - keys[i][0]) / h;
    const s2 = s * s;
    const s3 = s2 * s;
    return (
      (2 * s3 - 3 * s2 + 1) * keys[i][1] +
      (s3 - 2 * s2 + s) * h * m[i] +
      (3 * s2 - 2 * s3) * keys[i + 1][1] +
      (s3 - s2) * h * m[i + 1]
    );
  };
}

/** A CatmullRom curve through space, visited at chosen moments. */
export function path(keys: [number, number, number, number][]) {
  const curve = new CatmullRomCurve3(keys.map(([, x, y, z]) => new Vector3(x, y, z)), false, "catmullrom", 0.4);
  const at = track(keys.map(([t], i) => [t, i / (keys.length - 1)]));
  return (t: number, out: Vector3) => curve.getPoint(clamp(at(t), 0, 1), out);
}
