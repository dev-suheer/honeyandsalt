"use client";

import { Component, Suspense, lazy, useCallback, useEffect, useRef, useState, type ReactNode, type TouchEvent } from "react";
import { cookies } from "@/data/cookies";
import { playhead } from "./film/playhead";
import { hasWebGL } from "./webgl";

const Film = lazy(() => import("./film/Film"));

/** "live" once the film is drawn, "failed" when the page must do without it. */
function setFilm(state: "live" | "failed" | null) {
  if (state) document.documentElement.dataset.film = state;
  else delete document.documentElement.dataset.film;
}

class Boundary extends Component<{ onFail: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onFail();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function Still({ className, name, width, height }: { className: string; name: "trio" | "tray"; width: number; height: number }) {
  // A small pre-sized WebP with transparency, so next/image adds nothing.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={`/still-${name}.webp`} alt="" width={width} height={height} loading={name === "tray" ? "lazy" : "eager"} className={`still ${className}`} />;
}

function choose(index: number) {
  playhead.chosen = index;
  playhead.chosenAt = playhead.target;
}

/** Sideways swipes on phones step through the tray. Up and down still scrolls. */
function useSwipe(active: number) {
  const from = useRef<{ x: number; y: number } | null>(null);
  return {
    onTouchStart: (e: TouchEvent) => {
      from.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    },
    onTouchEnd: (e: TouchEvent) => {
      if (!from.current || active < 0) return;
      const [dx, dy] = [e.changedTouches[0].clientX - from.current.x, e.changedTouches[0].clientY - from.current.y];
      if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      const next = active - Math.sign(dx);
      if (next >= 0 && next < cookies.length) playhead.seek?.(next);
    },
  };
}

/**
 * One pinned stage. The words are ordinary HTML, readable before the film has
 * loaded and complete without it (reduced motion, no WebGL).
 */
export function Stage() {
  const [on, setOn] = useState(false);
  const [active, setActive] = useState(-1);

  const swipe = useSwipe(active);

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const decide = () => {
      setFilm(null);
      if (reduced.matches) return setOn(false);
      if (hasWebGL()) return setOn(true);
      setFilm("failed");
    };
    const id = window.setTimeout(decide, 50);
    reduced.addEventListener("change", decide);
    return () => {
      window.clearTimeout(id);
      reduced.removeEventListener("change", decide);
      setFilm(null);
    };
  }, []);

  const ready = useCallback(() => setFilm("live"), []);
  const fail = useCallback(() => {
    setFilm("failed");
    delete document.documentElement.dataset.world;
    setActive(-1);
    setOn(false);
  }, []);

  return (
    <div id="story">
      <span id="top" className="absolute top-0" />
      <span id="menu" />
      <div data-hold className="stage" {...swipe}>
        <div aria-hidden className="film-layer">
          {on && (
            <Boundary onFail={fail}>
              <Suspense fallback={null}>
                <Film onReady={ready} onActive={setActive} onFail={fail} />
              </Suspense>
            </Boundary>
          )}
        </div>

        <div data-frame className="frame">
          <section className="hero">
            <Still className="trio" name="trio" width={1500} height={820} />
            <h1 data-hero-line className="headline">
              Catch it while it’s warm.
            </h1>
            <div className="hero-foot">
              <div data-hero-line>
                <p>Small batch bakes, fresh from scratch, always. Now open in DHA Phase 6.</p>
                <p lang="ur-Latn" className="font-medium">
                  Jaldi aao, cookies garam hain.
                </p>
              </div>
              <a data-hero-line href="#menu" className="button">
                See the menu
              </a>
            </div>
          </section>

          <section data-ladies aria-labelledby="cookies-title" className="ladies">
            <Still className="ladies-still" name="tray" width={1500} height={960} />
            <div className="ladies-text">
              <div>
                <p data-line className="script">
                  Cookies
                </p>
                <h2 data-line id="cookies-title">
                  Meet the leading ladies.
                </h2>
                <p data-line className="intro">
                  Five cookies, baked through the day.
                </p>
              </div>
              <ul>
                {cookies.map((cookie, i) => (
                  <li data-line key={cookie.name}>
                    <button
                      type="button"
                      className="item"
                      aria-current={active === i || undefined}
                      onClick={() => playhead.seek?.(i)}
                      onFocus={(e) => e.currentTarget.matches(":focus-visible") && choose(i)}
                    >
                      <span className="item-name">{cookie.name}</span>
                      <span className="item-price">Rs {cookie.price}</span>
                      <span className="item-about">
                        <span>{cookie.description}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
