"use client";

import { useEffect } from "react";
import { ScrollTrigger } from "gsap/ScrollTrigger";

const LINE = 44; // the middle of the header
const EDGE = 175; // how far a drip hangs down
const SLACK = 6;

/**
 * Colours the header for whatever is behind it, and only shows it while a
 * section is held in place, so words never scroll through it. Inside the film the film decides (data-world).
 */
export function Tone() {
  useEffect(() => {
    const root = document.documentElement;
    const sections = [...document.querySelectorAll<HTMLElement>("[data-tone]")].filter((s) => s !== root);
    const held = [...document.querySelectorAll<HTMLElement>("[data-hold]")];
    let waiting = 0;
    const decide = () => {
      waiting = 0;
      let tone = root.dataset.world === "burgundy" ? "dark" : "light";
      let edge = false;
      for (const section of sections) {
        const { top } = section.getBoundingClientRect();
        if (top < LINE - EDGE / 2) tone = section.dataset.tone!;
        // A drip still hanging over the header
        edge ||= top < LINE + 40 && top > LINE - EDGE;
      }
      edge ||= !held.some((pin) => Math.abs(pin.getBoundingClientRect().top) < SLACK);
      if (root.dataset.tone !== tone) root.dataset.tone = tone;
      root.toggleAttribute("data-edge", edge);
    };
    const later = () => {
      waiting ||= requestAnimationFrame(decide);
    };
    const world = new MutationObserver(later);
    world.observe(root, { attributes: true, attributeFilter: ["data-world"] });
    // The page changes length when it falls back to stills
    let settle = 0;
    const length = new ResizeObserver(() => {
      window.clearTimeout(settle);
      settle = window.setTimeout(() => ScrollTrigger.refresh(), 200);
      later();
    });
    length.observe(document.body);
    window.addEventListener("scroll", later, { passive: true });
    decide();
    return () => {
      cancelAnimationFrame(waiting);
      window.clearTimeout(settle);
      world.disconnect();
      length.disconnect();
      window.removeEventListener("scroll", later);
      delete root.dataset.tone;
      root.removeAttribute("data-edge");
    };
  }, []);
  return null;
}
