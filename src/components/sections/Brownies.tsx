"use client";

import { lazy, useRef } from "react";
import { brownies, layers } from "@/data/brownies";
import { Drip } from "./Drip";
import { MenuList } from "./MenuList";

const BrownieScene = lazy(() => import("./BrownieScene"));

export function Brownies() {
  const track = useRef<HTMLDivElement>(null);
  const runway = useRef<HTMLDivElement>(null);
  const labels = useRef<HTMLOListElement>(null);
  return (
    <section data-tone="light" aria-labelledby="brownies-title" className="brownies">
      <Drip from="#3a1d13" to="#2c150d" shine="#ffe3c4" pool />
      <div ref={track}>
        <div data-hold data-pin className="pin">
          <BrownieScene track={track} runway={runway} labels={labels} />
          <ol ref={labels} aria-label="Layers, from the top" className="labels">
            {layers.map((name) => (
              <li key={name}>
                <i />
                <span>{name}</span>
              </li>
            ))}
          </ol>
          <div className="brownies-head">
            <p className="script">Brownies</p>
            <h2 id="brownies-title"><span>Five layers.</span> <span>Zero regrets.</span></h2>
            <p className="intro">Peanut butter, Nutella, caramel, Oreos and Biscoff, all in one Magic Layered.</p>
          </div>
          <div className="brownies-list">
            <MenuList items={brownies} />
            <p lang="ur-Latn" className="joke">
              Diet kal se.
            </p>
          </div>
        </div>
        <div ref={runway} className="runway" />
      </div>
    </section>
  );
}
