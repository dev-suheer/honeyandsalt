"use client";

import { Component, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Canvas, useThree } from "@react-three/fiber";
import { PerformanceMonitor } from "@react-three/drei";
import { ACESFilmicToneMapping, PCFShadowMap, PerspectiveCamera, SpotLight, Vector3 } from "three";
import { Studio } from "../film/Lights";
import { use3D } from "../webgl";

export const LENS = 28;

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

/** Builds the shaders in the background, then draws a few single frames, so a scene never enters blank or stuttering. */
function Settle({ onCompiled, onReady }: { onCompiled: () => void; onReady: () => void }) {
  const { invalidate, gl, scene, camera } = useThree();
  useEffect(() => {
    let id = 0;
    let gone = false;
    const draw = () => {
      if (gone) return;
      onCompiled();
      let n = 0;
      id = window.setInterval(() => {
        invalidate();
        if (++n === 3) onReady();
        if (n > 4) window.clearInterval(id);
      }, 90);
    };
    gl.compileAsync(scene, camera).then(draw, draw);
    return () => {
      gone = true;
      window.clearInterval(id);
    };
  }, [invalidate, gl, scene, camera, onCompiled, onReady]);
  return null;
}

/**
 * A 3D scene inside a page section. It is loaded almost two screens ahead,
 * and only moves while it crosses the middle of the window, so two scenes can
 * never run at the same time. `still` is shown whenever 3D is not possible.
 */
export function SceneCanvas({ children, still }: { children: ReactNode; still: ReactNode }) {
  const on = use3D();
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [running, setRunning] = useState(false);
  const [compiled, setCompiled] = useState(false);
  const [ready, setReady] = useState(false);
  const onCompiled = useCallback(() => setCompiled(true), []);
  const onReady = useCallback(() => setReady(true), []);
  const [failed, setFailed] = useState(false);
  const [quality, setQuality] = useState(1);

  useEffect(() => {
    let centred = false;
    const update = () => setRunning(centred && !document.hidden);
    const ahead = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      setNear(true);
      if (document.documentElement.dataset.film === "failed") setFailed(true);
    }, { rootMargin: "180% 0px" });
    const centre = new IntersectionObserver(([e]) => {
      centred = e.isIntersecting;
      update();
    }, { rootMargin: "-50% 0px" });
    ahead.observe(box.current!);
    centre.observe(box.current!);
    document.addEventListener("visibilitychange", update);
    return () => {
      ahead.disconnect();
      centre.disconnect();
      document.removeEventListener("visibilitychange", update);
    };
  }, []);

  const live = on && near && !failed;
  return (
    <div ref={box} aria-hidden className="scene" data-live={(live && ready) || undefined}>
      {(on === false || failed) && <div className="scene-still">{still}</div>}
      {live && (
        <Boundary onFail={() => setFailed(true)}>
          <Canvas
            dpr={Math.min(window.devicePixelRatio, 1.5) * quality}
            frameloop={!compiled ? "never" : running ? "always" : "demand"}
            resize={{ scroll: false, debounce: 0 }} // or it would wait for the scrolling to stop
            shadows={{ type: PCFShadowMap }}
            gl={{ alpha: true, antialias: true, toneMapping: ACESFilmicToneMapping, toneMappingExposure: 1.02, powerPreference: "high-performance" }}
            camera={{ fov: LENS, near: 0.5, far: 60 }}
            style={{ pointerEvents: "none" }}
            onCreated={({ gl }) => gl.domElement.addEventListener("webglcontextlost", () => setFailed(true), { once: true })}
          >
            <PerformanceMonitor bounds={() => [46, 58]} flipflops={2} onDecline={() => running && setQuality((q) => Math.max(0.6, q - 0.2))}>
              <Suspense fallback={null}>
                <Studio />
                {children}
                <Settle onCompiled={onCompiled} onReady={onReady} />
              </Suspense>
            </PerformanceMonitor>
          </Canvas>
        </Boundary>
      )}
    </div>
  );
}

/** Puts `target` at a point on screen (0 to 1), with one unit drawn `scale` pixels large. */
export function aim(camera: PerspectiveCamera, size: { width: number; height: number }, target: Vector3, view: { x: number; y: number; scale: number; yaw: number; pitch: number }) {
  const { width: w, height: h } = size;
  const d = h / (2 * Math.tan((LENS * Math.PI) / 360) * view.scale);
  camera.position.set(target.x + Math.sin(view.yaw) * Math.cos(view.pitch) * d, target.y + Math.sin(view.pitch) * d, target.z + Math.cos(view.yaw) * Math.cos(view.pitch) * d);
  camera.lookAt(target);
  camera.setViewOffset(w, h, (0.5 - view.x) * w, (0.5 - view.y) * h, w, h);
  camera.updateMatrixWorld();
}

/** 0 to 1 while a section is pinned. `runway` is the spare length the pin travels along. */
export function travelled(track: HTMLElement | null, runway: HTMLElement | null) {
  if (!track || !runway || !runway.offsetHeight) return 0;
  return Math.min(1, Math.max(0, -track.getBoundingClientRect().top / runway.offsetHeight));
}

/** The same warm lamp as in the film, for a subject about `reach` units wide. */
export function Lamp({ reach, y = 0, high = false }: { reach: number; y?: number; high?: boolean }) {
  const lamp = useRef<SpotLight>(null);
  useEffect(() => {
    lamp.current!.target.position.set(0, y, 0);
    lamp.current!.target.updateMatrixWorld();
  }, [y]);
  return (
    <>
      <spotLight ref={lamp} color="#ffebcf" decay={0} intensity={3.1} position={high ? [-2.2, y + 10.4, 4.2] : [-4.6, y + 8.5, 5.4]} angle={Math.atan(reach / 11)} penumbra={0.7} castShadow shadow-mapSize={1024} shadow-camera-near={3} shadow-camera-far={20} shadow-bias={-0.0005} shadow-normalBias={0.02} shadow-radius={5} />
      <hemisphereLight args={["#ffe9cc", "#a8744a", 1.35]} />
      <directionalLight color="#ffe6c6" intensity={0.9} position={[2.5, 2.6, -5]} />
    </>
  );
}
