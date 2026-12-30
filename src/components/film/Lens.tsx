"use client";

import { useEffect, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import {
  DepthTexture,
  HalfFloatType,
  Mesh,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  WebGLRenderTarget,
} from "three";

/** Set each frame by the film: the point that is in focus, and how strong the blur is
 * and how much depth behind the point stays sharp.
 * `rush` streaks the edges of the frame as something flies into the lens. */
export const focus = { point: new Vector3(), strength: 1, slack: 0.16, rush: 0 };

function adjust({ uniforms }: ShaderMaterial, lens: PerspectiveCamera, size: Vector2, focal: number) {
  uniforms.pixel.value.set(1 / size.x, 1 / size.y);
  uniforms.near.value = lens.near;
  uniforms.far.value = lens.far;
  uniforms.focal.value = focal;
  uniforms.rush.value = focus.rush;
  uniforms.slack.value = focus.slack;
  uniforms.size.value = size.y * 0.0085 * focus.strength;
}

/** Draws the scene directly. Used on phones and when frames start to drop. */
export function PlainLens() {
  useFrame(({ gl, scene, camera }) => gl.render(scene, camera), 1);
  return null;
}

/**
 * Light depth of field in one pass, then filmic tone mapping. The backdrop is
 * the page itself, so transparency is kept all the way through.
 */
export function SoftLens() {
  const rig = useMemo(() => {
    const target = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 2, depthTexture: new DepthTexture(1, 1) });
    const material = new ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      premultipliedAlpha: true,
      uniforms: {
        image: { value: target.texture },
        depth: { value: target.depthTexture },
        pixel: { value: new Vector2() },
        near: { value: 0.1 },
        far: { value: 100 },
        focal: { value: 5 },
        size: { value: 6 },
        slack: { value: 0.16 },
        rush: { value: 0 },
      },
      vertexShader: `varying vec2 v; void main() { v = uv; gl_Position = vec4(position.xy, 0., 1.); }`,
      fragmentShader: `
        varying vec2 v;
        uniform sampler2D image, depth; uniform vec2 pixel; uniform float near, far, focal, size, slack, rush;
        float blurAt(vec2 at) {
          float d = texture2D(depth, at).x;
          if (d > .99999) return 0.;
          float z = near * far / (far - d * (far - near));
          float off = (z - focal) / z;
          // Softens quickly behind the subject, slowly in front of it
          return clamp(off > 0. ? (off - slack) * 4. : (-off - .16) * 1.9, 0., 1.) * size;
        }
        void main() {
          vec4 centre = texture2D(image, v);
          vec4 sum = centre;
          float own = blurAt(v);
          own *= step(.5, own);
          // Most of the picture is sharp or empty: look around once and move on
          vec2 look = pixel * size * .6;
          float near4 = max(max(blurAt(v + look), blurAt(v - look)), max(blurAt(v + vec2(look.x, -look.y)), blurAt(v + vec2(-look.x, look.y))));
          float reach = max(own, min(near4, size * .5));
          int count = reach > .5 ? 15 : 1;
          for (int i = 1; i < count; i++) {
            float r = sqrt(float(i) / 14.) * reach;
            float a = float(i) * 2.39996;
            vec2 at = v + vec2(cos(a), sin(a)) * r * pixel;
            // A neighbour only spreads here if its own blur reaches this far
            float w = smoothstep(r - 1.2, r + .6, max(blurAt(at), own));
            sum += mix(centre, texture2D(image, at), w);
          }
          sum /= float(count);
          if (rush > 0.) {
            // Motion blur away from the centre, which itself stays sharp
            vec2 away = v - .5;
            float pull = smoothstep(.26, .75, length(away)) * .045 * rush;
            float shake = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
            for (int i = 1; i < 10; i++) sum += texture2D(image, v - away * pull * (float(i) - shake) / 9.);
            sum /= 10.;
          }
          gl_FragColor = vec4(sum.rgb / max(sum.a, .0001), 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          gl_FragColor = vec4(gl_FragColor.rgb * sum.a, sum.a);
        }`,
    });
    const quad = new Mesh(new PlaneGeometry(2, 2), material);
    quad.frustumCulled = false;
    const scene = new Scene();
    scene.add(quad);
    return { target, material, scene, camera: new OrthographicCamera(), size: new Vector2(), at: new Vector3() };
  }, []);

  useEffect(() => () => {
    rig.target.dispose();
    rig.material.dispose();
  }, [rig]);

  useFrame(({ gl, scene, camera }) => {
    const { target, material, size, at } = rig;
    gl.getDrawingBufferSize(size);
    if (target.width !== size.x || target.height !== size.y) target.setSize(size.x, size.y);
    const lens = camera as PerspectiveCamera;
    adjust(material, lens, size, Math.max(0.3, -at.copy(focus.point).applyMatrix4(lens.matrixWorldInverse).z));
    gl.setRenderTarget(target);
    gl.clear();
    gl.render(scene, camera);
    gl.setRenderTarget(null);
    gl.render(rig.scene, rig.camera);
  }, 1);
  return null;
}
