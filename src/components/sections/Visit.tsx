"use client";

import { lazy, useRef } from "react";
import { shop } from "@/data/shop";
import { Drip } from "./Drip";

const BoxScene = lazy(() => import("./BoxScene"));

export function Visit() {
  const track = useRef<HTMLDivElement>(null);
  const runway = useRef<HTMLDivElement>(null);
  const caught = useRef<HTMLDivElement>(null);
  return (
    <section data-tone="dark" aria-labelledby="visit-title" className="visit">
      <Drip from="#fcf2e1" to="#f3dfbd" />
      <div ref={track} id="visit">
        <div data-hold className="pin">
          <BoxScene track={track} runway={runway} caught={caught} />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="visit-girl" src="/brand/girl-walking.svg" alt="" width={664} height={754} loading="lazy" />
          <div ref={caught} className="caught">
            <h2>You caught it.</h2>
            <p>Four favourites, boxed and ready to go home with you.</p>
            <p lang="ur-Latn" className="joke">
              Pakra gaya!
            </p>
          </div>
          <div className="visit-text">
            <h2 id="visit-title">Come say hi.</h2>
            <dl>
              <dt>Address</dt>
              <dd>{shop.address}</dd>
              <dt>Hours</dt>
              <dd>{shop.hours}</dd>
              <dt>Phone</dt>
              <dd>
                <a href={`tel:${shop.phone.replaceAll(" ", "")}`}>{shop.phone}</a>
              </dd>
            </dl>
            <div className="visit-foot">
              <a href={shop.directions} target="_blank" rel="noreferrer" className="button">
                Get directions
              </a>
            </div>
          </div>
        </div>
        <div ref={runway} className="runway" />
      </div>
    </section>
  );
}
