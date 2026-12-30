"use client";

import { Environment } from "@react-three/drei";
import { BackSide } from "three";

/**
 * The room the cookies reflect: a warm kitchen with one small lamp top left.
 * Every light fades out softly. A shape with an edge would show up in the
 * chocolate as a hard white patch and make it look like plastic.
 */
export function Studio() {
  return (
    <Environment resolution={256} frames={1}>
      <mesh scale={20}>
        <sphereGeometry args={[1, 48, 32]} />
        <shaderMaterial
          side={BackSide}
          depthWrite={false}
          toneMapped={false}
          vertexShader={`varying vec3 v; void main() { v = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`}
          fragmentShader={`
            varying vec3 v;
            float glow(vec3 d, vec3 from, float tight) { return exp(tight * (dot(d, normalize(from)) - 1.)); }
            void main() {
              vec3 d = normalize(v);
              vec3 c = mix(vec3(.10, .055, .03), vec3(.20, .13, .08), smoothstep(-.7, .9, d.y));
              c += vec3(1., .80, .56) * glow(d, vec3(-4., 5., 3.), 6.) * .5;    // the room, lit by the lamp
              c += vec3(1., .80, .54) * glow(d, vec3(-4., 5.4, 3.4), 130.) * 15.; // the lamp
              c += vec3(1., .78, .54) * glow(d, vec3(5., 2., 3.), 7.) * .22;     // bounce from the right
              c += vec3(1., .80, .58) * glow(d, vec3(2.5, 3., -6.), 16.) * 1.7; // warm edge from behind
              gl_FragColor = vec4(c, 1.);
            }`}
        />
      </mesh>
    </Environment>
  );
}
