"use client";

import { useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Group, InstancedMesh, Matrix4, MeshStandardMaterial, PerspectiveCamera, Vector3 } from "three";
import { seeded, softDisc } from "../film/pieces";
import { damp, lerp, smoothstep, unit } from "../film/tracks";
import { BrownieModel, CLOSED, OPENED, heightOf } from "./BrownieModel";
import { grit, place } from "./bake";
import { Lamp, SceneCanvas, aim, travelled } from "./SceneCanvas";

type Props = { track: RefObject<HTMLDivElement | null>; runway: RefObject<HTMLDivElement | null>; labels: RefObject<HTMLOListElement | null> };

const SHUT = 0.84; // the moment the top lands

/** Knocked loose when the brownie closes. Position is a function of progress, so it also runs backwards. */
function Loose({ progress }: { progress: RefObject<number> }) {
  const mesh = useRef<InstancedMesh>(null);
  const shape = useMemo(() => grit(41), []);
  const material = useMemo(() => new MeshStandardMaterial({ color: "#2e160d", roughness: 0.85 }), []);
  const crumbs = useMemo(() => {
    const random = seeded(12);
    return Array.from({ length: 16 }, (_, i) => {
      const front = i % 2 === 0;
      const along = (random() * 2 - 1) * 1.05;
      return { x: front ? along : 1.18, z: front ? 1.18 : along, ox: front ? 0 : 0.15 + random() * 0.5, oz: front ? 0.15 + random() * 0.5 : 0, y: 0.3 + random() * 1.1, size: 0.022 + random() ** 2 * 0.05, turn: random() * 6 };
    });
  }, []);
  const m = useMemo(() => new Matrix4(), []);
  useFrame(() => {
    const t = unit(progress.current, SHUT, 0.95);
    mesh.current!.visible = t > 0;
    crumbs.forEach(({ x, z, ox, oz, y, size, turn }, i) => {
      const fall = Math.min(1, (t * 1.35) / Math.sqrt(y));
      mesh.current!.setMatrixAt(i, place(x + ox * Math.sqrt(fall), Math.max(size * 0.5, y * (1 - fall * fall)), z + oz * Math.sqrt(fall), size, turn + fall * 3, m));
    });
    mesh.current!.instanceMatrix.needsUpdate = true;
  });
  return <instancedMesh ref={mesh} args={[shape, material, crumbs.length]} castShadow frustumCulled={false} />;
}

function Scene({ track, runway, labels }: Props) {
  const size = useThree((s) => s.size);
  const progress = useRef<number>(-1);
  const open = useRef(0);
  const body = useRef<Group>(null);
  const disc = useMemo(() => softDisc(0.3), []);
  const temp = useMemo(() => ({ target: new Vector3(), v: new Vector3() }), []);
  const tags = useRef<HTMLElement[]>([]);
  useLayoutEffect(() => {
    tags.current = [...labels.current!.children] as HTMLElement[];
  }, [labels]);

  useFrame(({ camera }, delta) => {
    const want = travelled(track.current, runway.current);
    const p = (progress.current = progress.current < 0 ? want : damp(progress.current, want, 7, Math.min(delta, 0.05)));
    const o = (open.current = smoothstep(p, 0.1, 0.46) * (1 - smoothstep(p, 0.68, SHUT)));

    // A soft squash as the top lands, then it springs back
    const t = unit(p, SHUT - 0.01, 0.98);
    const squash = Math.sin(Math.min(1, t * 1.02) * Math.PI * 2.6) * (1 - t) ** 2 * 0.1;
    body.current!.scale.set(1 + squash * 0.4, 1 - squash, 1 + squash * 0.4);

    const { target, v } = temp;
    const wide = size.width >= size.height;
    const { width: w, height: h } = size;
    const full = wide ? Math.min(h * 0.158, w * 0.098) : Math.min(h * 0.093, w * 0.198);
    const yaw = lerp(0.52, 0.74, p);
    target.set(0, lerp(CLOSED, OPENED, o) * 0.5, 0);
    aim(camera as PerspectiveCamera, size, target, {
      x: wide ? lerp(0.72, 0.685, o) : lerp(0.5, 0.375, o),
      y: wide ? 0.535 : 0.66,
      scale: full * lerp(wide ? 1.22 : 1.3, 1, o),
      yaw,
      pitch: lerp(0.5, 0.3, o),
    });

    // Labels hang off the right-hand corner of each layer
    const shown = smoothstep(o, 0.72, 0.97);
    const column = wide ? w * 0.685 + full * 2.05 : w - 104;
    tags.current.forEach((tag, i) => {
      v.set(1.12, heightOf(5 - i, o), -1.12).project(camera);
      const [x, y] = [(v.x * 0.5 + 0.5) * w, (0.5 - v.y * 0.5) * h];
      tag.style.transform = `translate(${x}px, ${y}px)`;
      tag.style.width = `${Math.max(0, column - x)}px`;
      tag.style.setProperty("--shown", String(unit(shown, i * 0.12, 0.5 + i * 0.12)));
    });
  });

  return (
    <>
      <Lamp reach={4.4} y={1.6} high />
      <group ref={body}>
        <BrownieModel open={open} />
      </group>
      <Loose progress={progress} />
      <mesh rotation-x={-Math.PI / 2} position-y={0.001} receiveShadow>
        <planeGeometry args={[14, 14]} />
        <shadowMaterial color="#5a2a14" opacity={0.2} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0.08, 0.003, 0]} scale={4.1}>
        <planeGeometry />
        <meshBasicMaterial color="#4a200f" alphaMap={disc} transparent opacity={0.6} depthWrite={false} />
      </mesh>
    </>
  );
}

export default function BrownieScene(props: Props) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <SceneCanvas still={<img src="/still-brownie.webp" alt="" loading="lazy" />}>
      <Scene {...props} />
    </SceneCanvas>
  );
}
