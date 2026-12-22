import { Color, DoubleSide, MeshLambertMaterial, Vector3 } from 'three';

/** Values shared by every shader of the ocean. */
export const sea = {
  uTime: { value: 0 },
  /** Strength of sunlight patterns, 0 in the dark. */
  uSun: { value: 1 },
  /** Strength of everything that shines by itself. */
  uDark: { value: 0 },
  uFish: { value: new Vector3() },
  uFog: { value: new Color() },
  uFogNear: { value: 6 },
  uFogFar: { value: 60 },
};

const WORLD = `
  vWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
  vShine = aShine;`;

/** Sea bed, rocks and corals: painted clay with a net of sunlight on it. */
export function groundMaterial(): MeshLambertMaterial {
  const m = new MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uTime: sea.uTime, uSun: sea.uSun, uDark: sea.uDark });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aShine;\nvarying float vShine;\nvarying vec3 vWorld;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>${WORLD}`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uTime, uSun, uDark;
        varying float vShine;
        varying vec3 vWorld;
        float net(vec2 p, float t) {
          float v = 0.0;
          for (int i = 0; i < 3; i++) {
            float k = float(i);
            p += vec2(sin(p.y * 1.25 + t * (0.7 + k * 0.23) + k), cos(p.x * 1.15 - t * (0.6 + k * 0.17))) * 0.62;
            v += 1.0 / (abs(sin(p.x + p.y)) * 9.0 + 0.75);
          }
          return v / 3.0;
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          float up = clamp(normal.y * 0.5 + 0.7, 0.0, 1.0);
          float high = smoothstep(-42.0, -4.0, vWorld.y);
          float c = net(vWorld.xz * 0.55 + vWorld.y * 0.12, uTime);
          totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.98, 0.8) * (c * c * 1.5) * uSun * high * up;
          totalEmissiveRadiance += diffuseColor.rgb * vShine * (0.12 + 1.5 * uDark);
        }`);
  };
  return m;
}

/** Grass and kelp: sways with the water and gives way to the fish. */
export function softMaterial(): MeshLambertMaterial {
  const m = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uTime: sea.uTime, uFish: sea.uFish, uSun: sea.uSun });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aBend;\nuniform float uTime;\nuniform vec3 uFish;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          vec3 w = (modelMatrix * vec4(transformed, 1.0)).xyz;
          float k = min(aBend, 7.0) * 0.085;
          transformed.x += k * sin(uTime * 0.9 + w.x * 0.13 + w.y * 0.32);
          transformed.z += k * cos(uTime * 0.75 + w.z * 0.15 + w.y * 0.27);
          vec3 off = w - uFish;
          float near = max(0.0, 1.0 - length(off * vec3(1.0, 0.6, 1.0)) / 2.4);
          transformed.xz += normalize(off.xz + 0.001) * near * min(aBend, 1.4) * 0.9;
        }`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uSun;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.22 * uSun;');
  };
  return m;
}
