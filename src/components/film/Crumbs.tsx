"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
  AmbientLight,
  DirectionalLight,
  HalfFloatType,
  InstancedMesh,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  OrthographicCamera,
  Scene,
  ShaderMaterial,
  Texture,
  Vector3,
  WebGLRenderTarget,
} from "three";
import { playhead } from "./playhead";
import { brokenPiece, seeded } from "./pieces";
import { GROUND, LAND } from "./shot";
import { smoothstep, unit } from "./tracks";

type Piece = { at: Vector3; size: number; spin: Vector3; reach: number; up: number; burst: boolean };

/** Pieces hanging in the air along the fall, and the burst when it lands. */
function scatter(phone: boolean, seed: number, falling: number, bursting: number, big: number): Piece[] {
  const random = seeded(seed);
  const spin = () => new Vector3(random() * 6, random() * 6, random() * 6);
  const pieces: Piece[] = [];
  for (let i = 0; i < falling; i++) {
    const a = random() * Math.PI * 2;
    const r = 1.25 + random() * 2.1;
    const y = -3.5 - ((i + random() * 0.8) / falling) * 20.5;
    // Keep the lane in front of the lens clear when the cookie rushes in
    const z = y < -13 && y > -18.5 ? -Math.abs(Math.sin(a) * r) - 0.6 : Math.sin(a) * r;
    pieces.push({ at: new Vector3(Math.cos(a) * r, y, z), size: big * (0.35 + random() ** 2.2), spin: spin(), reach: 0, up: 0, burst: false });
  }
  for (let i = 0; i < bursting; i++) {
    const a = ((i + random() * 0.7) / bursting) * Math.PI * 2;
    pieces.push({
      at: new Vector3(Math.cos(a), 0, Math.sin(a)),
      size: big * (0.22 + random() ** 2 * 0.5),
      spin: spin(),
      // Shorter towards the words: to the right on desktop, towards us on phones
      reach: (0.12 + random() * 0.62) * (1 - 0.86 * Math.max(0, phone ? Math.sin(a) : Math.cos(a) + 0.15)),
      up: 0.5 + random() * 1.1,
      burst: true,
    });
  }
  return pieces;
}

function Pieces({ pieces, seed, breaks, roughness, material }: { pieces: Piece[]; seed: number; breaks: number; roughness: number; material: MeshStandardMaterial }) {
  const mesh = useRef<InstancedMesh>(null);
  const geometry = useMemo(() => brokenPiece(seed, breaks, roughness), [seed, breaks, roughness]);
  const dummy = useMemo(() => new Object3D(), []);
  const seen = useMemo(() => new Vector3(), []);

  useFrame(({ camera }) => {
    const p = playhead.position;
    pieces.forEach((piece, i) => {
      const { at, spin, size } = piece;
      let shown = size;
      if (piece.burst) {
        // Thrown out fast, then the air catches them
        const t = unit(p, LAND, LAND + 0.1);
        const s = 1 - (1 - t) ** 2.8;
        const out = 0.96 + piece.reach * s * 1.35;
        const y = Math.max(size * 0.42, 0.12 + piece.up * 2.6 * s * (1 - s) - 0.12 * s);
        dummy.position.set(at.x * out, GROUND + y, at.z * out);
        dummy.rotation.set(spin.x + s * 5, spin.y + s * 3, spin.z);
        shown = p > LAND ? size : 0;
      } else {
        // Falling too, only slower than the cookie, so they stream upwards past us
        const drift = (p - 0.2) * 14;
        dummy.position.set(at.x, at.y - drift * 0.35, at.z);
        dummy.rotation.set(spin.x + p * 40 * (0.5 + size), spin.y + p * 26, spin.z);
        shown = size * smoothstep(p, 0.185, 0.21) * (1 - smoothstep(p, 0.45, 0.47));
      }
      // Gone before it drifts up behind the header
      seen.copy(dummy.position).project(camera);
      shown *= 1 - smoothstep(seen.y, 0.6, 0.72);
      dummy.scale.setScalar(shown);
      dummy.updateMatrix();
      mesh.current!.setMatrixAt(i, dummy.matrix);
    });
    mesh.current!.instanceMatrix.needsUpdate = true;
    mesh.current!.visible = p > 0.18;
  });

  return <instancedMesh ref={mesh} args={[geometry, material, pieces.length]} frustumCulled={false} castShadow />;
}

/** Pieces that whip past the lens, far out of focus. */
const NEAR = [
  { at: 0.243, x: -0.84, size: 0.15, dark: false },
  { at: 0.266, x: 0.84, size: 0.13, dark: true },
  { at: 0.287, x: -0.86, size: 0.17, dark: false },
  { at: 0.306, x: 0.84, size: 0.12, dark: true },
  { at: 0.402, x: 0.84, size: 0.15, dark: false },
  { at: 0.428, x: -0.84, size: 0.13, dark: true },
];

/**
 * Photographs one real crumb and one real chunk, once. The passing pieces are
 * those photographs, blurred in the shader the way a lens would.
 */
function usePortraits(cookie: MeshStandardMaterial, chocolate: MeshStandardMaterial) {
  const gl = useThree((s) => s.gl);
  const portraits = useMemo(
    () => [false, true].map((dark) => {
      const target = new WebGLRenderTarget(256, 256, { type: HalfFloatType });
      const scene = new Scene();
      const mesh = new Mesh(brokenPiece(dark ? 34 : 5, dark ? 5 : 5, dark ? 0.09 : 0.12), dark ? chocolate : cookie);
      mesh.rotation.set(0.5, 0.7, 0.2);
      const lamp = new DirectionalLight("#fff6ea", dark ? 6 : 3.6);
      lamp.position.set(-2, 3, 2.4);
      scene.add(mesh, lamp, new AmbientLight("#fff3e6", dark ? 2.4 : 2));
      const camera = new OrthographicCamera(-1.7, 1.7, 1.7, -1.7, 0, 10);
      camera.position.z = 4;
      return { target, scene, camera };
    }),
    [cookie, chocolate],
  );
  useEffect(() => {
    for (const { target, scene, camera } of portraits) {
      gl.setRenderTarget(target);
      gl.clear();
      gl.render(scene, camera);
    }
    gl.setRenderTarget(null);
  }, [gl, portraits]);
  return portraits;
}

function NearPiece({ index, photo }: { index: number; photo: Texture }) {
  const { at, x, size } = NEAR[index];
  const mesh = useRef<Mesh>(null);
  const camera = useThree((s) => s.camera);
  const viewport = useThree((s) => s.size);
  const uniforms = useMemo(() => ({ photo: { value: photo }, turn: { value: index * 1.9 }, fade: { value: 1 } }), [photo, index]);

  useFrame(() => {
    const t = (playhead.camera - at) / 0.022; // -1 below the frame, 1 above it
    const m = mesh.current!;
    m.visible = Math.abs(t) < 1;
    if (!m.visible) return;
    const depth = 1.1;
    const half = depth * Math.tan((35 * Math.PI) / 360);
    const wide = half * Math.max(0.62, viewport.width / viewport.height);
    m.position.set(x * wide, t * (half + size * 0.5), -depth).applyMatrix4(camera.matrixWorld);
    // Fades below the header, so nothing ever passes behind it
    (m.material as ShaderMaterial).uniforms.fade.value = 1 - smoothstep(t * (half + size * 0.5) + size * 0.5, half * 0.5, half * 0.74);
    m.quaternion.copy(camera.quaternion);
    m.scale.set(size, size * 1.1, 1); // stretched a touch by speed
  });

  return (
    <mesh ref={mesh} renderOrder={10} frustumCulled={false}>
      <planeGeometry />
      <shaderMaterial
        transparent
        depthTest={false}
        depthWrite={false}
        uniforms={uniforms}
        vertexShader={`varying vec2 v; void main() { v = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`}
        fragmentShader={`
          varying vec2 v; uniform sampler2D photo; uniform float turn, fade;
          void main() {
            vec2 c = v - .5;
            c = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * c + .5;
            vec4 sum = vec4(0.);
            float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) * 6.283;
            for (int i = 0; i < 56; i++) {
              float r = sqrt((float(i) + .5) / 56.) * .016;
              float a = float(i) * 2.39996 + grain;
              vec2 at = c + vec2(cos(a), sin(a)) * r;
              vec4 s = texture2D(photo, at);
              sum += vec4(s.rgb * s.a, s.a) * step(0., at.x) * step(at.x, 1.) * step(0., at.y) * step(at.y, 1.);
            }
            sum /= 56.;
            gl_FragColor = vec4(sum.rgb / max(sum.a, .001), sum.a * fade);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`}
      />
    </mesh>
  );
}

export function Crumbs({ cookie, phone }: { cookie: MeshStandardMaterial; phone: boolean }) {
  const [crumb, crumbSmall, chunk] = useMemo(
    () => [scatter(phone, 11, phone ? 9 : 12, phone ? 6 : 8, 0.105), scatter(phone, 29, phone ? 9 : 13, phone ? 9 : 14, 0.085), scatter(phone, 47, phone ? 7 : 9, 4, 0.17)],
    [phone],
  );
  // Broken dough is paler and softer than the baked crust
  const dough = useMemo(() => {
    const copy = cookie.clone();
    copy.aoMap = null;
    copy.normalScale.set(1.3, 1.3);
    copy.vertexColors = false;
    copy.color.setRGB(1, 0.93, 0.8);
    return copy;
  }, [cookie]);
  const chocolate = useMemo(
    () => new MeshStandardMaterial({ color: "#3b2115", roughness: 0.34, normalMap: cookie.normalMap }),
    [cookie],
  );
  const [crumbPhoto, chunkPhoto] = usePortraits(dough, chocolate);
  return (
    <>
      <Pieces pieces={crumb} seed={5} breaks={5} roughness={0.13} material={dough} />
      <Pieces pieces={crumbSmall} seed={8} breaks={4} roughness={0.15} material={dough} />
      <Pieces pieces={chunk} seed={21} breaks={8} roughness={0.02} material={chocolate} />
      {NEAR.map((near, i) => (
        <NearPiece key={i} index={i} photo={(near.dark ? chunkPhoto : crumbPhoto).target.texture} />
      ))}
    </>
  );
}
