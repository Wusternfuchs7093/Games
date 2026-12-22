import { AdditiveBlending, Color, InstancedBufferAttribute, InstancedMesh, Mesh, PlaneGeometry, ShaderMaterial, Vector2 } from 'three';

const OUT = '\n#include <colorspace_fragment>\n';
export const pond = {
  uTime: { value: 0 },
  /** How far the player has swum, in size units. */
  uDrift: { value: new Vector2() },
  uDeep: { value: new Color() },
  uWarm: { value: new Color() },
  uLight: { value: new Color() },
};

/** Living water under the cells: soft light, drifting shapes and out-of-focus drops at several depths. */
export function pondFloor(): Mesh<PlaneGeometry, ShaderMaterial> {
  const m = new Mesh(new PlaneGeometry(1, 1), new ShaderMaterial({
    depthWrite: false, uniforms: { ...pond, uSpan: { value: 30 } },
    vertexShader: 'uniform float uSpan; varying vec2 vP; void main() { vP = position.xy * uSpan; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uTime; uniform vec2 uDrift; uniform vec3 uDeep, uWarm, uLight; varying vec2 vP;
      float h(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
      float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      float net(vec2 p, float t) {
        float v = 0.0;
        for (int i = 0; i < 3; i++) {
          float k = float(i);
          p += vec2(sin(p.y * 1.25 + t * (0.7 + k * 0.23) + k), cos(p.x * 1.15 - t * (0.6 + k * 0.17))) * 0.62;
          v += 1.0 / (abs(sin(p.x + p.y)) * 9.0 + 0.75);
        }
        return v / 3.0;
      }
      // Blurred discs at one depth.
      float drops(vec2 p, float r, float soft, float seed) {
        vec2 i = floor(p), f = fract(p) - 0.5; float a = h(i + seed);
        vec2 c = (vec2(h(i + seed + 3.1), h(i + seed + 7.7)) - 0.5) * 0.3 + 0.03 * vec2(sin(uTime * 0.4 + a * 9.0), cos(uTime * 0.3 + a * 7.0));
        float d = length(f - c), q = r * (0.4 + 0.6 * a);
        return step(0.45, a) * (smoothstep(q, q - soft, d) * 0.55 + smoothstep(soft, 0.0, abs(d - q + soft)) * 0.6);
      }
      // Big shapes that slowly swim far below.
      float shade(vec2 p, float seed) {
        vec2 i = floor(p), f = fract(p) - 0.5; float a = h(i + seed), t = a * 6.28 + sin(uTime * 0.15 + a * 6.0) * 0.4;
        f -= 0.1 * vec2(cos(uTime * 0.07 + a * 6.0), sin(uTime * 0.09 + a * 4.0));
        f = mat2(cos(t), -sin(t), sin(t), cos(t)) * f * 1.5;
        f.y += 0.05 * sin(f.x * 9.0 - uTime * 1.2 + a * 8.0);
        float w = 0.13 * smoothstep(-0.36, 0.12, f.x) * smoothstep(0.34, 0.1, f.x) + 0.05 * smoothstep(-0.2, -0.34, f.x) * smoothstep(-0.42, -0.36, f.x);
        return step(0.55, a) * smoothstep(0.07, -0.05, abs(f.y) - w);
      }
      void main() {
        vec2 w = vP + uDrift;
        float big = n(w * 0.11 + 4.0) * 0.65 + n(w * 0.27 - uTime * 0.03) * 0.35;
        vec3 c = mix(uDeep, uWarm, smoothstep(0.25, 0.75, big));
        c *= 1.0 - 0.34 * shade((vP + uDrift * 0.45) * 0.075, 2.0) - 0.2 * shade((vP + uDrift * 0.3) * 0.12 + 5.0, 9.0);
        float k = net(w * 0.42, uTime * 0.7);
        c += uLight * k * k * 0.34;
        c += uLight * drops((vP + uDrift * 0.6) * 0.21, 0.3, 0.12, 1.0) * 0.13;
        c += uLight * drops((vP + uDrift * 0.8) * 0.4 + 3.0, 0.2, 0.09, 5.0) * 0.14;
        c += uLight * 0.3 * smoothstep(11.0, 0.0, length(vP - vec2(-3.0, 4.0)));
        c *= 1.0 - 0.5 * smoothstep(5.0, 17.0, length(vP));
        gl_FragColor = vec4(c, 1.0);${OUT}
      }`,
  }));
  m.frustumCulled = false;
  m.renderOrder = -5;
  return m;
}

const BLOB = `
  attribute vec4 aLook; varying vec2 vU; varying vec4 vLook; varying vec3 vTint;
  void main() {
    vU = position.xy * 2.0; vLook = aLook; vTint = vec3(1.0);
    #ifdef USE_INSTANCING_COLOR
    vTint = instanceColor;
    #endif
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  }`;

/** Soft discs that lie flat in the water, all of one kind in one draw call. aLook: phase, squeeze, flash, alpha. */
export class Discs {
  readonly mesh: InstancedMesh<PlaneGeometry, ShaderMaterial>;
  private readonly look: InstancedBufferAttribute;

  constructor(readonly max: number, fragment: string, order: number, light = false, under = false) {
    const g = new PlaneGeometry(1, 1);
    this.look = new InstancedBufferAttribute(new Float32Array(max * 4), 4);
    g.setAttribute('aLook', this.look);
    this.mesh = new InstancedMesh(g, new ShaderMaterial({
      transparent: true, depthWrite: false, depthTest: under, uniforms: { uTime: pond.uTime }, vertexShader: BLOB, ...(light ? { blending: AdditiveBlending } : {}),
      fragmentShader: `uniform float uTime; varying vec2 vU; varying vec4 vLook; varying vec3 vTint;\n${fragment.replace('OUT', OUT)}`,
    }), max);
    this.mesh.setColorAt(0, new Color());
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
    this.mesh.count = 0;
  }

  setLook(i: number, phase: number, squeeze: number, flash: number, alpha: number): void { this.look.setXYZW(i, phase, squeeze, flash, alpha); }

  done(n: number): void {
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = this.look.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

const WOBBLE = `
  float a = atan(vU.y, vU.x), t = uTime + vLook.x;
  float edge = 0.84 + 0.035 * sin(a * 3.0 + t * 1.7) + 0.025 * sin(a * 5.0 - t * 2.3) + 0.02 * sin(a * 2.0 + t);
  float d = length(vU) / edge;`;

/** Jelly inside of a cell, under the body. */
export const JELLY_BACK = `void main() {${WOBBLE}
  float inside = smoothstep(1.0, 0.95, d);
  vec3 c = mix(vTint, vec3(1.0), 0.28 * smoothstep(0.5, 1.0, d)) + vLook.z;
  gl_FragColor = vec4(c, inside * (0.26 + 0.34 * pow(d, 3.0)) * vLook.w);OUT }`;
/** Shiny skin of a cell, above the body. */
export const JELLY_FRONT = `void main() {${WOBBLE}
  float rim = smoothstep(0.84, 0.95, d) * smoothstep(1.0, 0.965, d);
  float shine = smoothstep(0.075, 0.03, abs(length(vU - vec2(0.05, -0.08)) - 0.72)) * smoothstep(0.55, 0.95, dot(normalize(vU), normalize(vec2(-0.6, 0.8))));
  float dot2 = smoothstep(0.075, 0.045, length(vU - vec2(0.42, 0.5)));
  gl_FragColor = vec4(mix(vTint, vec3(1.0), 0.6), (rim * 0.6 + shine * 0.75 + dot2 * 0.5) * vLook.w);OUT }`;
/** Poisonous bubble. */
export const TOXIN = `void main() {${WOBBLE}
  float spin = 0.5 + 0.5 * sin(a * 7.0 + t * 1.3), thorn = smoothstep(1.0, 0.9, d - 0.12 * spin * spin);
  float skull = smoothstep(0.2, 0.12, length(vU - vec2(0.2, 0.05))) + smoothstep(0.16, 0.1, length(vU + vec2(0.24, -0.1))) + smoothstep(0.12, 0.07, length(vU - vec2(-0.02, -0.32)));
  vec3 c = mix(vec3(0.72, 0.2, 0.62), vec3(0.98, 0.6, 0.86), smoothstep(0.5, 1.0, d)) + 0.12 * sin(t * 3.0);
  gl_FragColor = vec4(mix(c, vec3(0.3, 0.02, 0.3), clamp(skull, 0.0, 1.0) * 0.75), thorn * (0.62 + 0.3 * smoothstep(0.7, 1.0, d)));OUT }`;
/** Cloud that hides whoever is inside. */
export const MURK = `void main() {
  float a = atan(vU.y, vU.x), t = uTime * 0.25 + vLook.x;
  float d = length(vU) + 0.07 * sin(a * 3.0 + t * 2.0) + 0.03 * sin(a * 5.0 - t * 3.0) + 0.05 * sin(vU.x * 6.0 + t * 4.0) * sin(vU.y * 5.0 - t * 3.0);
  gl_FragColor = vec4(vTint, smoothstep(0.98, 0.15, d) * vLook.w);OUT }`;
/** Light of a shard. */
export const GLOW = `void main() {
  float d = length(vU), a = atan(vU.y, vU.x), t = uTime + vLook.x;
  float ray = 0.6 + 0.4 * sin(a * 6.0 + t * 0.9) * sin(a * 4.0 - t * 0.6);
  gl_FragColor = vec4(vTint * (exp(-d * 4.5) * 1.1 + exp(-d * 2.2) * 0.4 * ray) * smoothstep(1.0, 0.6, d) * vLook.w, 1.0); }`;
