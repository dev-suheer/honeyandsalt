"use client";

import { useEffect, useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { Drip } from "./Drip";

gsap.registerPlugin(ScrollTrigger);

export function Bite() {
  const section = useRef<HTMLElement>(null);
  useEffect(() => {
    const media = gsap.matchMedia();
    media.add("(prefers-reduced-motion: no-preference)", () => {
      const scrollTrigger = { trigger: section.current, start: "top 60%", end: "bottom bottom", scrub: 0.6 };
      gsap.fromTo(".bite-hand", { yPercent: 86, rotate: 5 }, { yPercent: 0, rotate: 0, ease: "power2.out", scrollTrigger });
      gsap.fromTo(".bite-text", { y: 60 }, { y: -20, ease: "none", scrollTrigger });
    }, section);
    return () => media.revert();
  }, []);

  return (
    <section ref={section} data-tone="light" className="bite">
      <Drip from="#47161c" to="#3a1d13" shine="#ffe3c4" />
      <div aria-hidden className="bite-fade" />
      <div aria-hidden className="bite-fade bite-fade-low" />
      <div data-hold className="bite-pin">
        <h2 className="bite-text">
          for you, <span>i’d share.</span>
        </h2>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          className="bite-hand"
          src="/brand/hand-cookie.webp"
          srcSet="/brand/hand-cookie-560.webp 560w, /brand/hand-cookie.webp 772w"
          sizes="(min-aspect-ratio: 1/1) 62svh, 84vw"
          width={772}
          height={1074}
          loading="lazy"
          alt="A hand holding up half a cookie, thick with melted chocolate"
        />
      </div>
    </section>
  );
}
