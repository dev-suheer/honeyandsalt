"use client";

import { useMemo } from "react";
import { useLoader, useThree } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import { Color, DoubleSide, Group, Matrix4, Mesh, MeshPhysicalMaterial, RepeatWrapping, SRGBColorSpace, Texture, TextureLoader, type MeshPhysicalMaterialParameters } from "three";

/** Node names in cookies.glb, in menu order, each with its own dough. */
const FIVE = [
  { name: "james", tint: "#ffe9c4" },
  { name: "bougie", tint: "#eec092" },
  { name: "xoxo", tint: "#dcae84" },
  { name: "netflix", tint: "#fbdcae" },
  { name: "golden", tint: "#ffe2a4" },
];
const BAKED = 1.25; // vertex colours are stored divided by this

const TOPPINGS: Record<string, MeshPhysicalMaterialParameters> = {
  chocolate: { specularIntensity: 0.5, roughness: 0.42, clearcoat: 0.6, clearcoatRoughness: 0.2 },
  white: { roughness: 0.45, clearcoat: 0.4, clearcoatRoughness: 0.25 },
  salt: { roughness: 0.2, flatShading: true },
  nutella: { specularIntensity: 0.3, roughness: 0.45, clearcoat: 0.8, clearcoatRoughness: 0.15 },
  marshmallow: { roughness: 0.62 },
  pastry: { color: "#d9b184", roughness: 0.46, clearcoat: 0.35, clearcoatRoughness: 0.3, side: DoubleSide },
  glaze: { color: "#d67c10", roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.1, transparent: true, opacity: 0.5, envMapIntensity: 1.5 },
};

function prepare(maps: Texture[], anisotropy: number) {
  for (const map of maps) {
    map.flipY = false;
    map.anisotropy = anisotropy;
  }
  maps[0].colorSpace = SRGBColorSpace;
}

function tile(map: Texture, anisotropy: number) {
  map.wrapS = map.wrapT = RepeatWrapping;
  map.anisotropy = anisotropy;
}

/**
 * Fine crumb, hairline cracks and sugar on top of the scan. Subtle from afar,
 * full strength when the cookie rushes into the lens and the scan runs out of pixels.
 */
function crumble(material: MeshPhysicalMaterial, detail: Texture, closeness: { value: number }, place: Matrix4) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { detail: { value: detail }, closeness, place: { value: place } });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 crumbAt, crumbUp; uniform mat4 place;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\ncrumbAt = (place * vec4(position, 1.)).xyz; crumbUp = normal;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 crumbAt, crumbUp; uniform sampler2D detail; uniform float closeness;
        #ifndef USE_NORMALMAP_OBJECTSPACE
        uniform mat3 normalMatrix;
        #endif
        float sweet; vec3 slope;`,
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        // Projected from three sides, so it never stretches down a slope
        vec3 side = pow(abs(normalize(crumbUp)), vec3(5.));
        side /= side.x + side.y + side.z;
        vec3 q = crumbAt * 2.1;
        vec3 fromZ = texture2D(detail, q.xy).rgb, fromX = texture2D(detail, q.yz + .37).rgb, fromY = texture2D(detail, q.zx + .71).rgb;
        slope = vec3(0., fromX.rg - .5) * side.x + vec3(fromY.g - .5, 0., fromY.r - .5) * side.y + vec3(fromZ.rg - .5, 0.) * side.z;
        float tone = fromZ.b * side.z + fromX.b * side.x + fromY.b * side.y;
        sweet = smoothstep(.83, .95, tone) * closeness;
        float shade = mix(1., .02 + min(tone, .8) * 1.95, .22 + closeness * .7);
        // Up close the scan's own soft stains would look like smears
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.8, .47, .19), closeness * .55);
        diffuseColor.rgb *= vec3(shade, pow(shade, 1.3), pow(shade, 1.7));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1., .88, .68), sweet * .7);`,
      )
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .3, sweet);")
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\nnormal = normalize(mix(normal, nonPerturbedNormal, closeness * .85) - (normalMatrix * slope) * (.8 + closeness * 3.4));");
  };
}

export type Baked = { closeness: { value: number }; group: Group; salt: Mesh | null; dough: MeshPhysicalMaterial; light: (amount: number) => void };

/** The five cookies. They share one geometry file and one set of dough textures. */
export function useCookies(phone: boolean): Baked[] {
  const { nodes } = useGLTF("/models/cookies.glb", false);
  const size = phone ? "1k" : "2k";
  const [color, normal, orm] = useLoader(TextureLoader, ["color", "normal", "orm"].map((map) => `/models/dough-${size}-${map}.webp`));
  const detail = useLoader(TextureLoader, "/models/dough-detail.webp");
  const gl = useThree((s) => s.gl);

  return useMemo(() => {
    tile(detail, gl.capabilities.getMaxAnisotropy());
    prepare([color, normal, orm], gl.capabilities.getMaxAnisotropy());

    return FIVE.map(({ name, tint }) => {
      const group = new Group();
      const materials: { material: MeshPhysicalMaterial; color: Color; shine: number }[] = [];
      let salt: Mesh | null = null;
      const closeness = { value: 0 };
      let dough!: MeshPhysicalMaterial;
      for (const node of Object.values(nodes)) {
        const [owner, kind] = node.name.split("_");
        if (owner !== name || !(node instanceof Mesh)) continue;
        const material = new MeshPhysicalMaterial(
          kind === "dough"
            ? { color: tint, map: color, normalMap: normal, roughnessMap: orm, aoMap: orm, roughness: 1, clearcoat: 0.12, clearcoatRoughness: 0.5, vertexColors: true }
            : { ...TOPPINGS[kind], vertexColors: true },
        );
        if (kind !== "glaze") material.color.multiplyScalar(BAKED);
        if (kind === "dough") crumble(material, detail, closeness, node.matrix);
        materials.push({ material, color: material.color.clone(), shine: material.envMapIntensity });
        const mesh = new Mesh(node.geometry, material);
        mesh.position.copy(node.position);
        mesh.quaternion.copy(node.quaternion);
        mesh.scale.copy(node.scale);
        mesh.castShadow = kind !== "glaze" && kind !== "salt";
        mesh.receiveShadow = true;
        group.add(mesh);
        if (kind === "dough") dough = material;
        if (kind === "salt") salt = mesh;
      }
      return {
        group,
        salt,
        dough,
        closeness,
        light: (amount: number) => {
          for (const m of materials) {
            m.material.color.copy(m.color).multiplyScalar(amount);
            m.material.envMapIntensity = m.shine * amount;
          }
        },
      };
    });
  }, [nodes, color, normal, orm, detail, gl]);
}
