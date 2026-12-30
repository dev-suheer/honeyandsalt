"use client";

import { useLayoutEffect } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";
import { playhead } from "./playhead";
import { END, STOPS } from "./shot";

gsap.registerPlugin(ScrollTrigger);

/** Owns scrolling: one master timeline, scrubbed, moves the film from start to END. */
export function ScrollDirector({ phone }: { phone: boolean }) {
  useLayoutEffect(() => {
    if (process.env.NODE_ENV === "development") {
      const query = new URLSearchParams(location.search);
      const p = query.get("p");
      playhead.glazed = query.has("poured");
      playhead.frozen = p === null ? null : Math.min(1, Math.max(0, Number(p) || 0)) * END;
    }

    ScrollTrigger.config({ ignoreMobileResize: true });
    const lenis = new Lenis({
      lerp: 0.14,
      anchors: { duration: 3.4, easing: (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2) },
    });
    lenis.on("scroll", ScrollTrigger.update);
    const tick = (time: number) => lenis.raf(time * 1000);
    gsap.ticker.add(tick);
    gsap.ticker.lagSmoothing(0);

    const context = gsap.context(() => {
      gsap
        .timeline({ scrollTrigger: { trigger: "#story", start: "top top", end: "bottom bottom", scrub: true } })
        .fromTo(playhead, { target: 0 }, { target: END, ease: "none" });

      // The words share the film's clock but have no say in where the camera goes
      const text = gsap.timeline({ paused: true });
      text
        .to("[data-hero-line]", { y: phone ? -70 : -110, autoAlpha: 0, duration: 0.028, stagger: 0.004, ease: "power2.in" }, 0.122)
        .set("[data-ladies]", { autoAlpha: 1 }, 0.575)
        .fromTo("[data-line]", { y: 34, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.018, stagger: 0.0042, ease: "power3.out" }, 0.58)
        .set({}, {}, END);
      playhead.text = text;

      gsap.fromTo(".progress", { scaleY: 0 }, { scaleY: 1, ease: "none", scrollTrigger: { start: 0, end: "max", scrub: true } });
    });

    playhead.seek = (index) => {
      const story = document.querySelector<HTMLElement>("#story")!;
      const top = story.offsetTop + ((story.offsetHeight - window.innerHeight) * STOPS[index]) / END;
      // Slow enough to watch the caramel run, quick everywhere else
      lenis.scrollTo(top, { duration: Math.min(3.6, 1.2 + (Math.abs(top - window.scrollY) / window.innerHeight) * 1.1), easing: (t) => 1 - (1 - t) ** 3 });
    };

    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      playhead.pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
      playhead.pointer.y = (e.clientY / window.innerHeight) * 2 - 1;
    };
    window.addEventListener("pointermove", move, { passive: true });

    return () => {
      window.removeEventListener("pointermove", move);
      playhead.text = null;
      playhead.seek = null;
      context.revert();
      gsap.ticker.remove(tick);
      lenis.destroy();
    };
  }, [phone]);
  return null;
}
