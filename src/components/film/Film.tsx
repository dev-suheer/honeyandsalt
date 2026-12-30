"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { PerformanceMonitor } from "@react-three/drei";
import { ACESFilmicToneMapping, Camera, Group, HalfFloatType, Mesh, MeshBasicMaterial, Object3D, PCFShadowMap, PerspectiveCamera, Quaternion, Scene, SpotLight, Vector3, WebGLRenderTarget, WebGLRenderer } from "three";
import { Caramel } from "./Caramel";
import { useCookies } from "./Cookies";
import { Crumbs } from "./Crumbs";
import { PlainLens, SoftLens, focus } from "./Lens";
import { Studio } from "./Lights";
import { softDisc } from "./pieces";
import { advance, playhead } from "./playhead";
import { BOUGIE, FOV, GROUND, JAMES, LAND, NETFLIX, SWAP, activeAt, buildShot, pourAt } from "./shot";
import { ScrollDirector } from "./ScrollDirector";
import { clamp, damp, lerp, smoothstep, unit } from "./tracks";
import { Tray } from "./Tray";

type Props = { onReady: () => void; onActive: (index: number) => void };

const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const DEG = Math.PI / 180;

function World({ phone, soft, onReady, onActive }: Props & { phone: boolean; soft: boolean }) {
  const cookies = useCookies(phone);
  const size = useThree((s) => s.size);

  const shot = useMemo(() => {
    const frame = document.querySelector<HTMLElement>("[data-frame]")?.clientHeight ?? size.height;
    return buildShot({ phone, width: size.width, height: size.height, frame });
  }, [size, phone]);

  const places = useRef<(Group | null)[]>([]);
  const contacts = useRef<(Mesh | null)[]>([]);
  const lamp = useRef<SpotLight>(null);
  const tray = useRef<Group>(null);
  const disc = useMemo(() => softDisc(0.35), []);
  const time = useRef(0);
  const frames = useRef(0);
  const look = useRef({ x: 0, y: 0 });
  const active = useRef(-2);
  const covering = useRef(false);
  const warmth = useRef([0, 0, 0, 0, 0]); // how much each cookie is the active one
  const manual = useRef({ blend: 0, at: new Vector3() });
  const poured = useRef(0); // caramel poured by keyboard focus rather than scrolling
  const pour = useRef(0);
  const caramelLight = useRef(1);
  const temp = useMemo(() => ({ v: new Vector3(), t: new Vector3(), f: new Vector3(), q: new Quaternion(), flat: new Quaternion().setFromAxisAngle(X, -Math.PI / 2) }), []);

  useFrame(({ camera, gl, scene }, delta) => {
    const dt = Math.min(delta, 0.05);
    const frozen = playhead.frozen !== null;
    if (!frozen) time.current += dt;
    advance(dt);
    const { position: p, rotation: pr, camera: pc, chosen } = playhead;
    const { v, t, f, q, flat } = temp;

    // ---- which stop on the tray: scroll decides, unless a cookie was picked ----
    shot.focus(pc, f);
    const m = manual.current;
    if (chosen !== null) {
      const { x, z, rest } = shot.places[chosen];
      v.set(x, GROUND + rest, z);
      if (m.blend < 0.02) m.at.copy(f);
      m.at.lerp(v, 1 - Math.exp(-4.5 * dt));
    }
    m.blend = damp(m.blend, chosen !== null ? 1 : 0, chosen !== null ? 14 : 3.5, dt);
    f.lerp(m.at, m.blend * smoothstep(pc, 0.56, 0.6));

    // ---- camera ----
    const lens = camera as PerspectiveCamera;
    const at = shot.camera(pc, p, f, v, t);
    lens.position.copy(v);
    lens.lookAt(t);
    const { width: w, height: h } = size;
    lens.setViewOffset(w, h, (0.5 - at.x) * w, h / 2 - at.y * shot.layout.frame, w, h);
    lens.updateMatrixWorld();

    // ---- the change of world, while the cookie fills the lens ----
    const onTray = pc >= SWAP;
    const root = document.documentElement;
    const world = onTray ? "burgundy" : "cream";
    const covered = Math.abs(pc - SWAP) < 0.032;
    if (covered !== covering.current) {
      covering.current = covered;
      root.toggleAttribute("data-covered", covered);
    }
    if (root.dataset.world !== world) root.dataset.world = world;
    tray.current!.visible = onTray;

    // ---- the pointer, or a slow sway on phones ----
    const wantX = phone && !frozen ? Math.sin(time.current * 0.7) * 0.7 : playhead.pointer.x;
    const wantY = phone && !frozen ? Math.sin(time.current * 0.53 + 1) * 0.45 : playhead.pointer.y;
    look.current.x = damp(look.current.x, wantX, 3.2, dt);
    look.current.y = damp(look.current.y, wantY, 3.2, dt);
    const floating = 1 - smoothstep(p, 0.1, 0.135);

    const now = chosen ?? activeAt(p);
    const settled = smoothstep(p, 0.54, 0.59);

    // ---- the five cookies ----
    places.current.forEach((cookie, i) => {
      if (!cookie) return;
      const place = shot.places[i];
      warmth.current[i] = frozen ? Number(now === i) : damp(warmth.current[i], Number(now === i), 4, dt);
      const warm = warmth.current[i];
      let light = 1;
      cookie.visible = true;
      cookie.scale.setScalar(1);

      if (i === JAMES) {
        shot.heroPosition(p, cookie.position);
        shot.heroRotation(pr, pc, lens.quaternion, cookie.quaternion);
        cookie.position.y += shot.wobbleLift(pr);
      } else if (onTray) {
        cookie.position.set(place.x, GROUND + place.rest, place.z);
        cookie.quaternion.copy(flat);
        cookie.rotateZ(place.turn * DEG);
      } else if (i === BOUGIE || i === NETFLIX) {
        cookie.visible = shot.side(p, i === BOUGIE ? -1 : 1, cookie.position, cookie.quaternion);
      } else cookie.visible = false;

      if (floating > 0 && !onTray) {
        // Everyone floats at their own pace and leans towards the cursor
        const lean = i === JAMES ? 1 : 0.75;
        cookie.quaternion.premultiply(q.setFromAxisAngle(X, look.current.y * 0.22 * lean * floating));
        cookie.quaternion.premultiply(q.setFromAxisAngle(Y, look.current.x * 0.3 * lean * floating));
        cookie.position.x += look.current.x * (i === JAMES ? 0.07 : 0.025) * floating;
        cookie.position.y += Math.sin(time.current * (0.9 + i * 0.13) + i * 2.1) * 0.035 * floating;
      }
      if (onTray && p > LAND) {
        // The active one rises off the paper and turns its face to the light
        const up = warm * settled;
        const tilt = i === BOUGIE ? 0.1 : 0.22;
        cookie.position.y += up * (i === BOUGIE ? 0.16 : 0.26);
        cookie.quaternion.premultiply(q.setFromAxisAngle(X, up * tilt));
        cookie.quaternion.premultiply(q.setFromAxisAngle(Y, up * (0.12 + (frozen ? 0 : Math.sin(time.current * 0.5) * 0.05))));
        light = lerp(1, lerp(0.5, 1.06, warm), settled);
      }
      cookies[i].light(light);
      if (i === JAMES) cookies[i].closeness.value = smoothstep(pc, 0.27, 0.335) * (1 - smoothstep(pc, 0.37, 0.42));
      if (i === BOUGIE) caramelLight.current = light;

      const contact = contacts.current[i]!;
      const above = Math.max(0, cookie.position.y - GROUND - place.rest);
      contact.visible = onTray;
      contact.position.set(cookie.position.x + 0.04 + above * 0.12, GROUND + 0.03, cookie.position.z + 0.05);
      contact.scale.setScalar(2.5 + above * 0.8);
      (contact.material as MeshBasicMaterial).opacity = clamp(1 - above / 4.5, 0, 1) ** 2 * 0.8;
    });

    // ---- caramel: already on in the hero, poured live on the tray ----
    const byScroll = pourAt(p);
    if (!onTray) poured.current = 0;
    else if (chosen === BOUGIE) poured.current = Math.min(1, Math.max(poured.current, byScroll) + dt / 4.2);
    pour.current = onTray && !playhead.glazed ? Math.max(byScroll, poured.current) : 1;
    // Salt goes on last, dropped by hand
    const salt = cookies[BOUGIE].salt;
    const jamesSalt = cookies[JAMES].salt;
    if (jamesSalt) show(jamesSalt, Math.abs(pc - SWAP) > 0.024); // flakes look like tiles from this close
    if (salt) lower(salt, unit(pour.current, 0.92, 1));

    // ---- light ----
    const j = places.current[JAMES]!.position;
    const down = smoothstep(p, 0.42, LAND);
    if (p < LAND) v.copy(j);
    else v.copy(f).lerp(t, 1 - settled);
    const l = lamp.current!;
    l.position.set(v.x - lerp(3.6, 3.4, down), v.y + lerp(5.6, 6.6, down), v.z + lerp(5.6, 2.2, down));
    l.target.position.copy(v);
    l.target.updateMatrixWorld();
    l.angle = lerp(0.5, lerp(0.56, 0.36, settled), down);
    l.penumbra = lerp(0.6, 1, down);
    l.intensity = lerp(2.9, 3.5, down);

    // ---- focus ----
    focus.point.copy(p < LAND ? j : v);
    focus.strength = (1 - 0.75 * smoothstep(pc, 0.31, 0.34) * (1 - smoothstep(pc, 0.36, 0.39))) * lerp(1, 0.35, smoothstep(pc, 0.47, 0.52) * (1 - settled)) * (1 + settled * 0.5);
    focus.slack = lerp(0.16, 0.085, settled);

    focus.rush = smoothstep(pc, 0.328, 0.348) * (1 - smoothstep(pc, 0.352, 0.372));

    // ---- tell the page ----
    if (now !== active.current) {
      active.current = now;
      onActive(now);
    }
    if (++frames.current === 2) warmUp(gl, scene, camera, soft);
    if (frames.current === 4) onReady();
  });

  return (
    <>
      <spotLight ref={lamp} color="#ffebcf" decay={0} castShadow shadow-mapSize={phone ? 1024 : 2048} shadow-camera-near={2} shadow-camera-far={16} shadow-bias={-0.0005} shadow-normalBias={0.02} shadow-radius={4} />
      {/* Fills the dough without leaving a reflection on the wet parts */}
      <hemisphereLight args={["#ffe9cc", "#a8744a", 1.35]} />
      <directionalLight color="#ffe6c6" intensity={0.9} position={[2.5, 2.6, -5]} />

      {cookies.map(({ group }, i) => (
        <group key={i} ref={(g) => void (places.current[i] = g)}>
          <primitive object={group} />
          {i === BOUGIE && <Caramel amount={pour} light={caramelLight} phone={phone} />}
        </group>
      ))}
      <Crumbs cookie={cookies[JAMES].dough} phone={phone} />

      <group ref={tray}>
        <Tray size={shot.tray} />
      </group>
      {shot.places.map((_, i) => (
        <mesh key={i} ref={(c) => void (contacts.current[i] = c)} rotation-x={-Math.PI / 2} renderOrder={1}>
          <planeGeometry />
          <meshBasicMaterial color="#2a0f08" alphaMap={disc} transparent depthWrite={false} />
        </mesh>
      ))}
    </>
  );
}

/** Draws everything once, unseen, so nothing has to be uploaded in the middle of the fall. */
function warmUp(gl: WebGLRenderer, scene: Scene, camera: Camera, soft: boolean) {
  const changed: { object: Object3D; visible: boolean; culled: boolean }[] = [];
  scene.traverse((object) => {
    changed.push({ object, visible: object.visible, culled: object.frustumCulled });
    object.visible = true;
    object.frustumCulled = false;
  });
  // Same kind of target as the real thing, or the shaders would be built twice
  const target = soft ? new WebGLRenderTarget(4, 4, { type: HalfFloatType }) : null;
  gl.setRenderTarget(target);
  gl.render(scene, camera);
  gl.setRenderTarget(null);
  target?.dispose();
  for (const { object, visible, culled } of changed) {
    object.visible = visible;
    object.frustumCulled = culled;
  }
}

function show(mesh: Mesh, visible: boolean) {
  mesh.visible = visible;
}

function lower(salt: Mesh, t: number) {
  salt.visible = t > 0;
  salt.userData.home ??= salt.position.z;
  salt.position.z = salt.userData.home + (1 - t) ** 1.6 * 2.4;
}

export default function Film({ onReady, onActive, onFail }: Props & { onFail: () => void }) {
  const [phone, setPhone] = useState(() => !window.matchMedia("(min-aspect-ratio: 1/1) and (min-width: 560px)").matches);
  const small = useMemo(() => window.matchMedia("(pointer: coarse)").matches, []);
  const [quality, setQuality] = useState(2); // 2 full, 1 fewer pixels, 0 no depth of field either
  const [running, setRunning] = useState(true);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const media = window.matchMedia("(min-aspect-ratio: 1/1) and (min-width: 560px)");
    const change = () => setPhone(!media.matches);
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, []);

  // Rest when nobody is looking
  useEffect(() => {
    let onScreen = true;
    const update = () => setRunning(onScreen && !document.hidden);
    const watch = new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting;
      update();
    });
    watch.observe(box.current!);
    document.addEventListener("visibilitychange", update);
    return () => {
      watch.disconnect();
      document.removeEventListener("visibilitychange", update);
    };
  }, []);

  const plain = phone || small || quality === 0; // no depth of field
  const cap = phone || small ? 1.5 : 1.75;
  const pixels = Math.min(window.devicePixelRatio, cap) * (quality < 2 ? 0.75 : 1);

  return (
    <div ref={box} className="h-full w-full">
      <Canvas
        dpr={pixels}
        frameloop={running ? "always" : "never"}
        shadows={{ type: PCFShadowMap }}
        gl={{ alpha: true, antialias: phone || small, toneMapping: ACESFilmicToneMapping, toneMappingExposure: 1.02, powerPreference: "high-performance" }}
        camera={{ fov: FOV, near: 0.1, far: 80 }}
        style={{ pointerEvents: "none" }}
        onCreated={({ gl }) => gl.domElement.addEventListener("webglcontextlost", onFail, { once: true })}
      >
        <PerformanceMonitor bounds={() => [48, 58]} flipflops={3} onDecline={() => playhead.frozen === null && setQuality((q) => Math.max(0, q - 1))}>
          <Suspense fallback={null}>
            <Studio />
            <World phone={phone} soft={!plain} onReady={onReady} onActive={onActive} />
            {plain ? <PlainLens /> : <SoftLens />}
          </Suspense>
        </PerformanceMonitor>
      </Canvas>
      <ScrollDirector phone={phone} />
    </div>
  );
}
