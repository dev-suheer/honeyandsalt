import { useEffect, useState } from "react";

let answer: boolean | undefined;

export function hasWebGL() {
  if (answer !== undefined) return answer;
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    answer = Boolean(gl);
  } catch {
    answer = false;
  }
  return answer;
}

/** Undecided until mounted; false with reduced motion or without WebGL. */
export function use3D() {
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const decide = () => setOn(!reduced.matches && hasWebGL());
    const id = window.setTimeout(decide, 60);
    reduced.addEventListener("change", decide);
    return () => {
      window.clearTimeout(id);
      reduced.removeEventListener("change", decide);
    };
  }, []);
  return on;
}
