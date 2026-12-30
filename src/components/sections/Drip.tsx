"use client";

import { useEffect, useId, useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

gsap.registerPlugin(ScrollTrigger);

type Finger = [centre: number, radius: number, length: number];

/** Thick icing over an edge: rounded fingers, joined by soft sagging curves. */
function outline(fingers: Finger[], width: number, base: number, top: number, wavy: boolean) {
  let d = `M0 ${top}V${base}`;
  let x = 0;
  for (const [c, r, length] of fingers) {
    const f = r * 1.15;
    d += `Q${(x + c - r - f) / 2} ${base - 7} ${c - r - f} ${base}`;
    d += `C${c - r - f * 0.3} ${base + 1} ${c - r} ${base + f * 0.5} ${c - r} ${base + f * 1.1}`;
    d += `V${base + length - r}A${r} ${r * 1.1} 0 0 0 ${c + r} ${base + length - r}V${base + f * 1.1}`;
    d += `C${c + r} ${base + f * 0.5} ${c + r + f * 0.3} ${base + 1} ${c + r + f} ${base}`;
    x = c + r + f;
  }
  d += `Q${(x + width) / 2} ${base - 7} ${width} ${base}V${top}`;
  // A pool has a wavy upper edge of its own; otherwise it grows out of the section above
  if (wavy) for (let i = 4; i > 0; i--) d += `C${width * (i - 0.33) / 4} ${top + (i % 2 ? 22 : -20)} ${width * (i - 0.66) / 4} ${top + (i % 2 ? 22 : -20)} ${(width * (i - 1)) / 4} ${top}`;
  return `${d}Z`;
}

const BACK: Finger[] = [[96, 17, 78], [262, 21, 118], [430, 15, 64], [612, 23, 132], [800, 16, 72], [962, 20, 108], [1130, 15, 60], [1300, 22, 124]];
const FRONT: Finger[] = [[40, 15, 52], [180, 24, 128], [345, 18, 74], [520, 27, 158], [705, 17, 66], [880, 24, 116], [1048, 19, 82], [1212, 26, 146], [1374, 16, 58]];

/**
 * The edge between two sections. It hangs from the section above and runs a
 * little further as the page scrolls. `from` is the colour it grows out of.
 */
export function Drip({ from, to, shine = "#fff", pool = false }: { from: string; to: string; shine?: string; pool?: boolean }) {
  const id = useId();
  const base = pool ? 84 : 26;
  const tall = 164 + base;
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const media = gsap.matchMedia();
    media.add("(prefers-reduced-motion: no-preference)", () => {
      const scrollTrigger = { trigger: box.current, start: "top bottom", end: "top top-=10%", scrub: 0.7 };
      gsap.fromTo("[data-run='1']", { scaleY: pool ? 0.72 : 0.35 }, { scaleY: 1, ease: "none", scrollTrigger });
      gsap.fromTo("[data-run='0']", { scaleY: pool ? 0.8 : 0.5 }, { scaleY: 1, ease: "none", scrollTrigger });
    }, box);
    return () => media.revert();
  }, [pool]);

  return (
    <div ref={box} aria-hidden className={pool ? "drip drip-pool" : "drip"}>
      {[BACK, FRONT].map((fingers, i) => (
        <svg key={i} data-run={i} width="100%" height={tall}>
          <defs>
            <linearGradient id={`${id}g${i}`} x1="0" y1="0" x2="0" y2={tall} gradientUnits="userSpaceOnUse">
              <stop offset="0" stopColor={from} />
              <stop offset="0.16" stopColor={from} />
              <stop offset={i ? 0.55 : 0.4} stopColor={to} />
            </linearGradient>
            <filter id={`${id}b${i}`} x="-50%" y="-20%" width="200%" height="140%">
              <feGaussianBlur stdDeviation="1.6" />
            </filter>
            <pattern id={`${id}p${i}`} width="1440" height={tall + 40} patternUnits="userSpaceOnUse">
              <path d={outline(fingers, 1440, base, pool ? 24 : -2, pool)} fill={`url(#${id}g${i})`} />
              {i === 1 &&
                fingers.map(([c, r, length]) => (
                  <g key={c} stroke={shine} strokeLinecap="round" fill="none" filter={`url(#${id}b${i})`}>
                    <path d={`M${c - r * 0.5} ${base + r * 1.5}V${base + length - r * 0.9}`} strokeWidth={r * 0.2} opacity="0.26" />
                    <path d={`M${c - r * 0.42} ${base + length - r * 0.5}q${r * 0.3} ${r * 0.62} ${r * 0.8} ${r * 0.5}`} strokeWidth={r * 0.17} opacity="0.3" />
                  </g>
                ))}
            </pattern>
          </defs>
          <rect width="100%" height={tall} fill={`url(#${id}p${i})`} />
        </svg>
      ))}
    </div>
  );
}
