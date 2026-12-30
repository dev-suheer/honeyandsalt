"use client";

import { use, useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import { useFrame, useLoader } from "@react-three/fiber";
import { Group, InstancedMesh, LatheGeometry, Matrix4, Mesh, MeshPhysicalMaterial, TextureLoader, Vector2 } from "three";
import { seeded } from "../film/pieces";
import { lerp, smoothstep } from "../film/tracks";
import { grainy, grit, place } from "./bake";
import { baked } from "./oven";
import { PARTS, sag } from "./recipes";

export const CLOSED = PARTS.reduce((a, b) => a + b);
const GAPS = [0, 0.34, 0.3, 0.62, 0.4, 0.38, 0.38];
export const OPENED = CLOSED + GAPS.reduce((a, b) => a + b);

/** Centre height of a part, for an amount of opening from 0 to 1. */
export function heightOf(part: number, open: number) {
  let y = 0;
  for (let i = 0; i < part; i++) y += PARTS[i];
  let gaps = 0;
  for (let i = 1; i <= part; i++) gaps += GAPS[i];
  // The top lets go first, the bottom last
  const own = smoothstep(open, (1 - part / 6) * 0.35, 0.65 + (1 - part / 6) * 0.35);
  return y + PARTS[part] / 2 + gaps * own;
}

/** Threads of caramel that pull thin as the layers part. */
const THREADS = [[-0.86, 0.98, 1], [-0.34, 1.04, 0.7], [0.3, 1.0, 1.15], [0.98, 0.76, 0.85], [1.04, 0.1, 1.05], [0.94, -0.55, 0.7], [-1.02, 0.35, 0.9], [-0.96, -0.6, 1], [0.1, 0.45, 0.8]];

type Scatter = { count: number; size: number; edge: number; seed: number; y: number };
function Crumb({ count, size, edge, seed, y, material, geometry }: Scatter & { material: MeshPhysicalMaterial; geometry: ReturnType<typeof grit> }) {
  const mesh = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const random = seeded(seed);
    const m = new Matrix4();
    for (let i = 0; i < count; i++) {
      let [x, z] = [(random() * 2 - 1) * 1.1, (random() * 2 - 1) * 1.1];
      const outside = random() < edge;
      if (outside) {
        const rim = 1.05 + random() * 0.13;
        if (random() < 0.5) x = Math.sign(x) * rim;
        else z = Math.sign(z) * rim;
      }
      const s = size * (0.45 + random() ** 2 * 1.1);
      mesh.current!.setMatrixAt(i, place(x, y * (outside ? random() * 1.4 - 0.7 : 1) - sag(x, z, 0.05) + s * 0.2, z, s, random() * 6, m));
    }
    mesh.current!.instanceMatrix.needsUpdate = true;
  }, [count, size, edge, seed, y]);
  return <instancedMesh ref={mesh} args={[geometry, material, count]} castShadow receiveShadow frustumCulled={false} />;
}

/** The Magic Layered brownie. `open` moves its layers apart, 0 to 1. */
export function BrownieModel({ open }: { open: RefObject<number> }) {
  const shapes = use(baked("brownie"));
  const detail = useLoader(TextureLoader, "/models/dough-detail.webp");
  const parts = useRef<(Group | null)[]>([]);
  const threads = useRef<(Mesh | null)[]>([]);
  const last = useRef(-1);

  const look = useMemo(() => {
    const base = { vertexColors: true, roughness: 0.85 };
    const material = {
      cake: grainy(new MeshPhysicalMaterial({ ...base, roughness: 0.78, clearcoat: 0.12, clearcoatRoughness: 0.45 }), detail, { scale: 1.15, shade: 0.9, bump: 3 }),
      skin: new MeshPhysicalMaterial({ ...base, roughness: 0.52, specularIntensity: 0.45, clearcoat: 0.22, clearcoatRoughness: 0.42 }),
      peanut: grainy(new MeshPhysicalMaterial({ ...base, color: "#b0824f", roughness: 0.8, specularIntensity: 0.35 }), detail, { scale: 2.6, shade: 0.55, bump: 1.5, sugar: 0.1 }),
      nutella: new MeshPhysicalMaterial({ ...base, color: "#33190f", roughness: 0.5, specularIntensity: 0.2, clearcoat: 0.55, clearcoatRoughness: 0.14 }),
      caramel: new MeshPhysicalMaterial({ ...base, color: "#7a450b", roughness: 0.5, specularIntensity: 0.15, clearcoat: 0.45, clearcoatRoughness: 0.18, envMapIntensity: 1.3, emissive: "#5a3404", emissiveIntensity: 0.12 }),
      thread: new MeshPhysicalMaterial({ color: "#a8640f", roughness: 0.4, clearcoat: 0.5, clearcoatRoughness: 0.2, emissive: "#7a4406", emissiveIntensity: 0.3 }),
      oreo: grainy(new MeshPhysicalMaterial({ ...base, color: "#130d0c", roughness: 0.8 }), detail, { scale: 1.6, shade: 0.8, bump: 2.6 }),
      crumb: new MeshPhysicalMaterial({ color: "#1b1312", roughness: 0.78 }),
      cream: new MeshPhysicalMaterial({ color: "#efe3cf", roughness: 0.6 }),
      spread: new MeshPhysicalMaterial({ ...base, color: "#8c5a30", roughness: 0.45, specularIntensity: 0.35, clearcoat: 0.2, clearcoatRoughness: 0.3 }),
      biscuit: new MeshPhysicalMaterial({ color: "#a87440", roughness: 0.85 }),
    };
    const strand = Array.from({ length: 25 }, (_, i) => {
      const t = i / 24;
      return new Vector2(0.011 + 0.05 * Math.abs(t * 2 - 1) ** 5 + 0.004 * Math.sin(t * 17), t - 0.5);
    });
    return {
      material,
      strand: new LatheGeometry(strand, 10),
      grit: [grit(5), grit(9), grit(13)],
    };
  }, [detail]);

  useFrame(() => {
    const o = open.current;
    if (o === last.current) return;
    last.current = o;
    parts.current.forEach((part, i) => part && (part.position.y = heightOf(i, o)));
    // Threads hang between the caramel and the Oreo below it
    const from = heightOf(3, o) - PARTS[3] * 0.35;
    const to = heightOf(2, o) + PARTS[2] * 0.2;
    const gap = Math.max(0.001, from - to);
    threads.current.forEach((thread, i) => {
      if (!thread) return;
      const [x, z, girth] = THREADS[i];
      thread.visible = gap > 0.09;
      const thin = girth * lerp(2.6, 1.15, smoothstep(gap, 0.1, 0.55));
      thread.position.set(x, (from + to) / 2 - sag(x, z, 0.08), z);
      thread.scale.set(thin, gap * 1.12, thin);
    });
  });

  const { material: m } = look;
  const solid = { castShadow: true, receiveShadow: true };
  return (
    <group>
      <group ref={(g) => void (parts.current[0] = g)}>
        <mesh geometry={shapes.base} material={m.cake} {...solid} />
      </group>
      <group ref={(g) => void (parts.current[1] = g)}>
        <mesh geometry={shapes.spread} material={m.spread} {...solid} />
        <Crumb count={900} size={0.034} edge={0.32} seed={3} y={0.05} material={m.biscuit} geometry={look.grit[0]} />
      </group>
      <group ref={(g) => void (parts.current[2] = g)}>
        <mesh geometry={shapes.oreo} material={m.oreo} {...solid} />
        <Crumb count={330} size={0.066} edge={0.55} seed={7} y={0.05} material={m.crumb} geometry={look.grit[1]} />
        <Crumb count={150} size={0.06} edge={0.6} seed={17} y={0.06} material={m.cream} geometry={look.grit[2]} />
      </group>
      <group ref={(g) => void (parts.current[3] = g)}>
        <mesh geometry={shapes.caramel} material={m.caramel} {...solid} />
      </group>
      <group ref={(g) => void (parts.current[4] = g)}>
        <mesh geometry={shapes.nutella} material={m.nutella} {...solid} />
      </group>
      <group ref={(g) => void (parts.current[5] = g)}>
        <mesh geometry={shapes.peanut} material={m.peanut} {...solid} />
        <Crumb count={70} size={0.036} edge={0.4} seed={27} y={0.09} material={m.biscuit} geometry={look.grit[0]} />
      </group>
      <group ref={(g) => void (parts.current[6] = g)}>
        <mesh geometry={shapes.cap} material={m.cake} {...solid} />
        <mesh geometry={shapes.top} material={m.skin} position-y={PARTS[6] / 2 - 0.02} {...solid} />
      </group>
      {THREADS.map((_, i) => (
        <mesh key={i} ref={(t) => void (threads.current[i] = t)} geometry={look.strand} material={m.thread} castShadow visible={false} />
      ))}
    </group>
  );
}
