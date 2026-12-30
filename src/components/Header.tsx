"use client";

import { useState } from "react";

import { shop } from "@/data/shop";

export function Header() {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <>
      <header className="header" onKeyDown={(e) => e.key === "Escape" && close()}>
        <a href="#top" className="brand" onClick={close}>
          <span aria-hidden className="brand-girl" />
          HONEY &amp; SALT
        </a>
        <button type="button" className="nav-toggle" aria-expanded={open} aria-controls="nav" aria-label={open ? "Close links" : "Open links"} onClick={() => setOpen(!open)}>
          <span />
          <span />
        </button>
        <nav id="nav" className="nav" data-open={open || undefined}>
          <a href="#menu" onClick={close}>
            Menu
          </a>
          <a href="#our-story" onClick={close}>
            Our story
          </a>
          <a href="#visit" onClick={close}>
            Visit
          </a>
          <a href={shop.directions} target="_blank" rel="noreferrer" className="directions" onClick={close}>
            <span>Get directions</span>
          </a>
        </nav>
      </header>
      <div aria-hidden className="progress" />
    </>
  );
}
