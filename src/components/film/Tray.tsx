"use client";

import { useMemo } from "react";
import { BufferAttribute, ExtrudeGeometry, Path, PlaneGeometry, Shape } from "three";
import { softDisc } from "./pieces";
import { GROUND, type TraySize } from "./shot";

function outline<T extends Path>(path: T, w: number, h: number, r: number) {
  const [x, y] = [w / 2, h / 2];
  path.moveTo(-x + r, -y).lineTo(x - r, -y).absarc(x - r, -y + r, r, -Math.PI / 2, 0, false);
  path.lineTo(x, y - r).absarc(x - r, y - r, r, 0, Math.PI / 2, false);
  path.lineTo(-x + r, y).absarc(-x + r, y - r, r, Math.PI / 2, Math.PI, false);
  path.lineTo(-x, -y + r).absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5, false);
  return path;
}

/** Baking paper: flat under the cookies, creased, and curling up at the rim. */
function paper({ width, depth }: TraySize) {
  const geometry = new PlaneGeometry(width - 0.5, depth - 0.42, Math.round(width * 19), Math.round(depth * 19));
  const at = geometry.attributes.position as BufferAttribute;
  const colour = new Float32Array(at.count * 3);
  // Long, sharp folds from being torn off a roll and scrunched into place
  const folds = Array.from({ length: 15 }, (_, i) => ({ a: i * 2.4, d: Math.sin(i * 5.3) * 2.6, h: 0.008 + 0.012 * Math.abs(Math.sin(i * 3.1)) }));
  for (let i = 0; i < at.count; i++) {
    const [x, y] = [at.getX(i), at.getY(i)];
    let z = 0.006 * Math.sin(x * 3.1 + y * 1.7) * Math.sin(y * 2.3 - x);
    for (const { a, d, h } of folds) z += h * Math.exp(-Math.abs(x * Math.cos(a) + y * Math.sin(a) - d + 0.06 * Math.sin(x * 2 + a)) * 9);
    const edge = Math.max(Math.abs(x) / (width / 2 - 0.25), Math.abs(y) / (depth / 2 - 0.21));
    z += Math.max(0, edge - 0.93) ** 1.5 * 9 * (0.7 + 0.4 * Math.sin(x * 2.1 + y * 3));
    at.setXYZ(i, x + Math.sin(y * 4) * 0.02 * edge ** 6, y + Math.sin(x * 3.3) * 0.03 * edge ** 6, z - 0.012);
    // Butter marks: baking paper goes darker where it has soaked through
    const soak = 0.94 + 0.06 * Math.sin(x * 1.9 + 1) * Math.sin(y * 2.4);
    colour.set([soak, soak * 0.985, soak * 0.95], i * 3);
  }
  geometry.setAttribute("color", new BufferAttribute(colour, 3));
  geometry.computeVertexNormals();
  return geometry;
}

export function Tray({ size }: { size: TraySize }) {
  const { width, depth, x, z } = size;
  const parts = useMemo(() => {
    const wall = outline(new Shape(), width, depth, 0.5);
    wall.holes.push(outline(new Path(), width - 0.16, depth - 0.16, 0.42));
    const base = outline(new Shape(), width - 0.06, depth - 0.06, 0.47);
    const bevel = { bevelEnabled: true, bevelSize: 0.045, bevelThickness: 0.045, bevelSegments: 4, curveSegments: 16 };
    return {
      wall: new ExtrudeGeometry(wall, { depth: 0.26, ...bevel }),
      base: new ExtrudeGeometry(base, { depth: 0.04, bevelEnabled: false, curveSegments: 16 }),
      paper: paper(size),
      shade: softDisc(0.25),
    };
  }, [width, depth, size]);

  return (
    <group position={[x, GROUND, z]} rotation-x={-Math.PI / 2}>
      <mesh position-z={-0.16} scale={[width * 1.5, depth * 1.7, 1]} renderOrder={-3}>
        <planeGeometry />
        <meshBasicMaterial color="#1a0507" alphaMap={parts.shade} transparent opacity={0.85} depthWrite={false} />
      </mesh>
      <mesh geometry={parts.base} position-z={-0.08} receiveShadow>
        <meshStandardMaterial color="#2b2523" metalness={0.75} roughness={0.5} />
      </mesh>
      <mesh geometry={parts.wall} position-z={-0.08} castShadow receiveShadow>
        <meshStandardMaterial color="#38302d" metalness={0.8} roughness={0.38} />
      </mesh>
      <mesh geometry={parts.paper} receiveShadow>
        <meshStandardMaterial color="#8f6844" vertexColors roughness={0.82} />
      </mesh>
    </group>
  );
}
