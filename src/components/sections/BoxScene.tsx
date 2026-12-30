"use client";

import { use, useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import { useFrame, useLoader, useThree } from "@react-three/fiber";
import { BoxGeometry, DoubleSide, Group, MeshPhysicalMaterial, PerspectiveCamera, TextureLoader, Vector3 } from "three";
import { useCookies } from "../film/Cookies";
import { softDisc } from "../film/pieces";
import { damp, lerp, smoothstep, unit } from "../film/tracks";
import { BrownieModel } from "./BrownieModel";
import { grainy } from "./bake";
import { baked } from "./oven";
import { BOX } from "./recipes";
import { Lamp, SceneCanvas, aim, travelled } from "./SceneCanvas";
import { CakeSlab, TiramisuCup } from "./Treats";

type Props = { track: RefObject<HTMLDivElement | null>; runway: RefObject<HTMLDivElement | null>; caught: RefObject<HTMLDivElement | null> };
const { width: W, depth: D, height: H, card: C } = BOX;

/** Where each treat ends up, how it leans, and when it falls. */
const DROPS = [
  { at: [-0.78, 0.46, 0.5], lean: [0.3, 0, -0.08], turn: 0.3, scale: 0.8, from: 0.22 }, // cookie
  { at: [0.88, 0.11, 0.58], lean: [0, 0, 0], turn: 0.26, scale: 0.55, from: 0.34 }, // brownie
  { at: [1.02, 0.11, -0.76], lean: [0, 0, 0], turn: 0, scale: 0.84, from: 0.46 }, // tiramisu
  { at: [-0.66, 0.11, -0.84], lean: [0, 0, 0], turn: -0.1, scale: 0.88, from: 0.58 }, // cake
];
const FALL = 0.13;

/** Falls, then two small bounces. Returns height above the resting place. */
function drop(t: number, from: number) {
  if (t < 0.52) return from * (1 - (t / 0.52) ** 2);
  const hop = (a: number, b: number, h: number) => (t > a && t < b ? h * 4 * ((t - a) / (b - a)) * ((b - t) / (b - a)) : 0);
  return hop(0.52, 0.8, 0.2) + hop(0.8, 0.96, 0.06);
}

/** A sheet of card: coloured faces, raw paper along the cut edges. */
function useCard() {
  const detail = useLoader(TextureLoader, "/models/dough-detail.webp");
  return useMemo(() => {
    const face = grainy(new MeshPhysicalMaterial({ color: "#5b2027", roughness: 0.62, specularIntensity: 0.5 }), detail, { scale: 0.9, shade: 0.12, bump: 0.12 });
    const inner = grainy(new MeshPhysicalMaterial({ color: "#4b1b21", roughness: 0.75, specularIntensity: 0.4 }), detail, { scale: 0.9, shade: 0.12, bump: 0.12 });
    const cut = new MeshPhysicalMaterial({ color: "#b98f7c", roughness: 0.9 });
    const fold = new MeshPhysicalMaterial({ color: "#6a2830", roughness: 0.55 });
    return { face, inner, cut, fold };
  }, [detail]);
}
type Card = ReturnType<typeof useCard>;

/** A flat panel in its own x/y plane. `y` runs away from the fold at the origin. */
function Panel({ w, h, card, taper = 0 }: { w: number; h: number; card: Card; taper?: number }) {
  const shape = useMemo(() => {
    const g = new BoxGeometry(w, h, C, 1, 1, 1).translate(0, h / 2, 0);
    const at = g.attributes.position;
    for (let i = 0; i < at.count; i++) if (at.getY(i) > h / 2) at.setX(i, at.getX(i) - Math.sign(at.getX(i)) * taper);
    g.computeVertexNormals();
    return g;
  }, [w, h, taper]);
  return (
    <>
      <mesh geometry={shape} material={[card.cut, card.cut, card.cut, card.cut, card.face, card.inner]} castShadow receiveShadow />
      <mesh rotation-z={Math.PI / 2} material={card.fold} castShadow>
        <cylinderGeometry args={[C * 0.56, C * 0.56, w, 10]} />
      </mesh>
    </>
  );
}

function Scene({ track, runway, caught }: Props) {
  const size = useThree((s) => s.size);
  const phone = size.width < size.height;
  const [cookie] = useCookies(phone);
  const shapes = use(baked("treats"));
  const card = useCard();
  const progress = useRef(-1);
  const shut = useRef(0);
  const frames = useRef(0);
  const treats = useRef<(Group | null)[]>([]);
  const lid = useRef<Group>(null);
  const lips = useRef<(Group | null)[]>([]);
  const paper = useRef<Group>(null);
  const whole = useRef<Group>(null);
  const disc = useMemo(() => softDisc(0.3), []);
  const wax = useMemo(() => new MeshPhysicalMaterial({ color: "#efdfc4", roughness: 0.6, side: DoubleSide }), []);
  const target = useMemo(() => new Vector3(), []);
  const caption = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    caption.current = caught.current;
  }, [caught]);

  useFrame(({ camera }, delta) => {
    const want = travelled(track.current, runway.current);
    const p = (progress.current = progress.current < 0 ? want : damp(progress.current, want, 7, Math.min(delta, 0.05)));
    const open = smoothstep(p, 0.02, 0.19) * (1 - smoothstep(p, 0.76, 0.91));

    lid.current!.rotation.x = lerp(Math.PI / 2, -1.02, open);
    lips.current.forEach((lip) => lip && (lip.rotation.x = lerp(Math.PI / 2, 0.55, smoothstep(open, 0, 0.5))));
    paper.current!.scale.y = lerp(0.8, 1, smoothstep(open, 0.1, 0.6));

    // Everything is drawn once before the scene fades in, so the first treat lands without a hitch
    const early = ++frames.current < 3;
    DROPS.forEach(({ at, lean, turn, scale, from }, i) => {
      const t = early ? 1 : unit(p, from, from + FALL);
      const group = treats.current[i]!;
      const up = drop(t, 5.4);
      group.visible = early || (t > 0 && (open > 0.02 || p < 0.7)); // nothing to draw under a shut lid
      group.position.set(at[0], at[1] + up, at[2]);
      const tip = Math.min(1, up * 0.5) * (i % 2 ? -0.22 : 0.22);
      group.rotation.set(lean[0] + tip, turn, lean[2] - tip * 0.6);
      group.scale.setScalar(scale);
    });

    // The box gives a little under each landing, and when the lid drops
    let dip = 0;
    for (const at of [...DROPS.map((d) => d.from + FALL * 0.52), 0.89]) {
      const t = unit(p, at, at + 0.05);
      dip += Math.sin(t * Math.PI * 2) * (1 - t) * 0.018;
    }
    whole.current!.scale.set(1 + dip * 0.4, 1 - dip, 1 + dip * 0.4);

    const { width: w, height: h } = size;
    target.set(0, 0.5, 0);
    aim(camera as PerspectiveCamera, size, target, {
      x: phone ? 0.655 : 0.405,
      y: phone ? 0.4 : 0.67,
      scale: phone ? Math.min(w * 0.138, h * 0.072) : Math.min(w * 0.088, h * 0.134),
      yaw: -0.42,
      pitch: 0.74,
    });

    if (caption.current) {
      const shown = smoothstep(p, 0.89, 0.96);
      caption.current.style.opacity = String(shown);
      caption.current.style.transform = `translateY(${(1 - shown) * 18}px)`;
    }
  });

  return (
    <>
      <Lamp reach={4.4} y={0.6} />
      <group ref={whole}>
        {/* floor and walls */}
        <mesh position-y={C / 2} material={card.inner} receiveShadow>
          <boxGeometry args={[W, C, D]} />
        </mesh>
        <group position={[0, C / 2, D / 2]}><Panel w={W} h={H} card={card} /></group>
        <group position={[0, C / 2, -D / 2]} rotation-y={Math.PI}><Panel w={W} h={H} card={card} /></group>
        <group position={[W / 2, C / 2, 0]} rotation-y={Math.PI / 2}><Panel w={D} h={H} card={card} /></group>
        <group position={[-W / 2, C / 2, 0]} rotation-y={-Math.PI / 2}><Panel w={D} h={H} card={card} /></group>
        {/* the lid turns on the top of the back wall; its three lips fold down over the outside */}
        <group position={[0, H + C, -D / 2 - C]}>
          <group ref={lid}>
            <group rotation-y={Math.PI}><Panel w={W + C * 2.4} h={D + C * 2.6} card={card} /></group>
            <group position={[0, D + C * 2.6, 0]}><group ref={(g) => void (lips.current[0] = g)}><group rotation-y={Math.PI}><Panel w={W + C * 2.4} h={0.5} card={card} taper={0.02} /></group></group></group>
            <group position={[W / 2 + C * 1.2, D / 2 + C, 0]} rotation-z={-Math.PI / 2}><group ref={(g) => void (lips.current[1] = g)}><group rotation-y={Math.PI}><Panel w={D} h={0.42} card={card} taper={0.16} /></group></group></group>
            <group position={[-W / 2 - C * 1.2, D / 2 + C, 0]} rotation-z={Math.PI / 2}><group ref={(g) => void (lips.current[2] = g)}><group rotation-y={Math.PI}><Panel w={D} h={0.42} card={card} taper={0.16} /></group></group></group>
          </group>
        </group>
        <group ref={paper}>
          <mesh geometry={shapes.lining} material={wax} castShadow receiveShadow />
        </group>
        <group ref={(g) => void (treats.current[0] = g)}><group rotation-x={-Math.PI / 2}><primitive object={cookie.group} /></group></group>
        <group ref={(g) => void (treats.current[1] = g)}><BrownieModel open={shut} /></group>
        <group ref={(g) => void (treats.current[2] = g)}><group scale-y={0.9}><TiramisuCup /></group></group>
        <group ref={(g) => void (treats.current[3] = g)}><CakeSlab /></group>
      </group>
      <mesh rotation-x={-Math.PI / 2} position-y={-0.002} receiveShadow>
        <planeGeometry args={[20, 20]} />
        <shadowMaterial color="#16040a" opacity={0.5} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0.1, 0.001, 0.05]} scale={[W * 1.75, D * 1.8, 1]}>
        <planeGeometry />
        <meshBasicMaterial color="#1a0509" alphaMap={disc} transparent opacity={0.75} depthWrite={false} />
      </mesh>
    </>
  );
}

export default function BoxScene(props: Props) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <SceneCanvas still={<img src="/still-box.webp" alt="" loading="lazy" />}>
      <Scene {...props} />
    </SceneCanvas>
  );
}
