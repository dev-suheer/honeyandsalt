"use client";

import { use, useLayoutEffect, useMemo, useRef } from "react";
import { useLoader } from "@react-three/fiber";
import { InstancedMesh, LatheGeometry, Matrix4, MeshPhysicalMaterial, SphereGeometry, TextureLoader, Vector2 } from "three";
import { seeded } from "../film/pieces";
import { grainy, grit, noise, place } from "./bake";
import { baked } from "./oven";
import { CAKE } from "./recipes";

const solid = { castShadow: true, receiveShadow: true };

/** A slice of layer cake, standing on y = 0. */
export function CakeSlab() {
  const shapes = use(baked("treats"));
  const detail = useLoader(TextureLoader, "/models/dough-detail.webp");
  const look = useMemo(() => {
    const sponge = grainy(new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.9 }), detail, { scale: 1.6, shade: 0.75, bump: 2 });
    const cream = new MeshPhysicalMaterial({ color: "#f6e8cf", roughness: 0.5, specularIntensity: 0.4, clearcoat: 0.2, clearcoatRoughness: 0.4 });
    const berry = new MeshPhysicalMaterial({ color: "#7a121c", roughness: 0.4, specularIntensity: 0.4, clearcoat: 0.8, clearcoatRoughness: 0.15 });
    return [sponge, cream, berry, sponge, cream];
  }, [detail]);
  const top = CAKE.reduce((a, b) => a + b);
  const nuts = useRef<InstancedMesh>(null);
  const [nut, berry] = useMemo(() => [grit(61), new SphereGeometry(1, 24, 18)], []);
  const [green] = useMemo(() => [new MeshPhysicalMaterial({ color: "#7f8a34", roughness: 0.8 })], []);
  useLayoutEffect(() => {
    const random = seeded(8);
    const m = new Matrix4();
    for (let i = 0; i < 70; i++) nuts.current!.setMatrixAt(i, place((random() + random() - 1) * 0.66, top + 0.01, (random() * 2 - 1) * 0.38, 0.014 + random() ** 2 * 0.026, random() * 6, m));
    nuts.current!.instanceMatrix.needsUpdate = true;
  }, [top]);
  return (
    <>
      <instancedMesh ref={nuts} args={[nut, green, 70]} castShadow frustumCulled={false} />
      {[[-0.34, 0.06, 0.115], [-0.13, -0.09, 0.1], [-0.16, 0.17, 0.09]].map(([x, z, r]) => (
        <mesh key={x} geometry={berry} material={look[2]} position={[x, top + r * 0.75, z]} scale={[r, r * 0.92, r]} {...solid} />
      ))}
      {CAKE.map((height, i) => (
        <mesh key={i} geometry={shapes[`cake${i}`]} material={look[i]} position-y={CAKE.slice(0, i).reduce((a, b) => a + b, height / 2)} {...solid} />
      ))}
    </>
  );
}

const lathe = (points: [number, number][], turns = 48) => new LatheGeometry(points.map(([r, y]) => new Vector2(r, y)), turns);

/** Tiramisu in a clear cup: coffee sponge, mascarpone, cocoa on top. Stands on y = 0. */
export function TiramisuCup() {
  const detail = useLoader(TextureLoader, "/models/dough-detail.webp");
  const cup = useMemo(() => {
    const wall = (y: number) => 0.4 + y * 0.13;
    const band = (from: number, to: number, wobble: number) => {
      const g = lathe([[0, from], [wall(from), from], [wall((from + to) / 2), (from + to) / 2], [wall(to), to], [0, to]]);
      const at = g.attributes.position;
      for (let i = 0; i < at.count; i++) at.setY(i, at.getY(i) + noise(at.getX(i) * 3.4, wobble, at.getZ(i) * 3.4) * 0.022);
      g.computeVertexNormals();
      return g;
    };
    const top = lathe([[0.52, 0.9], [0.49, 0.96], [0.4, 0.99], [0.3, 1.005], [0.2, 1.015], [0.1, 1.02], [0, 1.02]]);
    const at = top.attributes.position;
    for (let i = 0; i < at.count; i++) at.setY(i, at.getY(i) + noise(at.getX(i) * 5, 3, at.getZ(i) * 5) * 0.035);
    top.computeVertexNormals();
    const sponge = grainy(new MeshPhysicalMaterial({ color: "#7a4722", roughness: 0.85 }), detail, { scale: 2.4, shade: 0.8, bump: 2 });
    const cream = new MeshPhysicalMaterial({ color: "#f7e9cd", roughness: 0.55 });
    return {
      bands: [
        { g: band(0.05, 0.27, 1), m: sponge },
        { g: band(0.27, 0.47, 2), m: cream },
        { g: band(0.47, 0.67, 5), m: sponge },
        { g: band(0.67, 0.92, 8), m: cream },
        { g: top, m: grainy(new MeshPhysicalMaterial({ color: "#4a2512", roughness: 1 }), detail, { scale: 4.2, shade: 0.95, bump: 1.6 }) },
      ],
      glass: lathe([[0, 0], [0.42, 0], [0.435, 0.03], [0.565, 1.06], [0.59, 1.075], [0.59, 1.1], [0.555, 1.1]]),
      clear: new MeshPhysicalMaterial({ color: "#fff4e4", transparent: true, opacity: 0.16, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1.6, depthWrite: false }),
    };
  }, [detail]);
  return (
    <>
      {cup.bands.map(({ g, m }, i) => (
        <mesh key={i} geometry={g} material={m} {...solid} />
      ))}
      <mesh geometry={cup.glass} material={cup.clear} />
    </>
  );
}
