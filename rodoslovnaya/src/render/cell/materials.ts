import {
  AdditiveBlending, BufferAttribute, Color, IcosahedronGeometry, InstancedBufferAttribute, InstancedMesh, Mesh, PlaneGeometry, ShaderMaterial, SphereGeometry, Vector2,
} from 'three';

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

/** Soft shade under a body, it makes the cell float over the bottom. */
export const SHADE = `void main() { float d = length(vU); gl_FragColor = vec4(vTint, exp(-d * d * 3.2) * smoothstep(1.0, 0.7, d) * vLook.w);OUT }`;
/** Where a hunter is going to jump: a wedge along +Y that fills up. squeeze: 0 wedge, 1 circle. flash: how full it is. */
export const AIM = `void main() {
  float d = length(vU), a = atan(vU.x, vU.y), beat = 0.85 + 0.15 * sin(uTime * 22.0);
  float wedge = smoothstep(0.34, 0.3, abs(a)) * smoothstep(1.0, 0.97, d) * smoothstep(0.1, 0.25, d);
  float body = mix(wedge, smoothstep(1.0, 0.97, d), vLook.y);
  float rim = mix(max(smoothstep(0.05, 0.0, abs(abs(a) - 0.31) * d), smoothstep(0.05, 0.0, abs(d - 0.965))), smoothstep(0.045, 0.0, abs(d - 0.965)), vLook.y) * body;
  float full = smoothstep(vLook.z + 0.015, vLook.z - 0.015, d) * body;
  gl_FragColor = vec4(vTint + 0.25 * rim, (body * 0.16 + full * 0.42 + rim * 0.9) * beat * vLook.w);OUT }`;
/** Short flashes. squeeze: 0 a wave in the water, 1 lightning, 2 a star of a blow. flash: age from 0 to 1. */
export const FLASH = `
  float h1(float x) { return fract(sin(x * 91.7) * 4375.5); }
  void main() {
    float d = length(vU), a = atan(vU.y, vU.x), age = vLook.z, off = 1.0 - age, v = 0.0;
    if (vLook.y < 0.5) {
      float r = 1.0 - pow(1.0 - age, 2.5);
      v = smoothstep(0.16 * off + 0.02, 0.0, abs(d - r * 0.92)) * off;
    } else if (vLook.y < 1.5) {
      float step1 = floor(uTime * 24.0);
      for (int i = 0; i < 7; i++) {
        float k = float(i), q = k * 0.898 + h1(k + step1) * 0.5, bend = 0.0, w = 0.5;
        for (int j = 0; j < 3; j++) { float f = 5.0 * pow(2.0, float(j)), c = floor(d * f); bend += w * (mix(h1(c + k * 7.0 + step1), h1(c + 1.0 + k * 7.0 + step1), fract(d * f)) - 0.5); w *= 0.55; }
        float da = abs(atan(sin(a - q - bend * 0.8), cos(a - q - bend * 0.8))) * d;
        v += smoothstep(0.05, 0.0, da) + 0.35 * smoothstep(0.17, 0.0, da);
      }
      v = v * smoothstep(1.0, 0.8, d) * off + smoothstep(0.05, 0.0, abs(d - 0.96)) * off * 0.8 + 0.25 * off * smoothstep(1.0, 0.0, d);
    } else {
      float ray = pow(abs(cos(a * 3.5 + vLook.x)), 5.0);
      v = smoothstep(0.25 + 0.75 * ray, 0.0, d / (0.35 + 0.65 * sqrt(age))) * off * 1.6;
    }
    gl_FragColor = vec4(vTint, clamp(v, 0.0, 1.0) * vLook.w);OUT }`;
/** Health of a wounded one. flash: how much is left. */
export const LIFE = `void main() {
  vec2 q = vec2(max(0.0, abs(vU.x) - 0.88) * 7.5, vU.y); float d = length(q);
  vec3 c = vU.x < vLook.z * 2.0 - 1.0 ? mix(vec3(1.0, 0.36, 0.26), vTint, smoothstep(0.2, 0.7, vLook.z)) : vec3(0.16, 0.1, 0.12);
  gl_FragColor = vec4(mix(c + 0.14 * smoothstep(0.0, 0.5, vU.y), vec3(0.1, 0.06, 0.09), smoothstep(0.62, 0.72, max(d, 0.0))), smoothstep(1.0, 0.9, d) * vLook.w);OUT }`;
/** Stars around a dizzy head. */
export const STARS = `void main() {
  float v = 0.0;
  for (int i = 0; i < 4; i++) {
    float q = float(i) * 1.571 + uTime * 4.0; vec2 p = vU - vec2(cos(q), sin(q) * 0.62) * 0.68; float a = atan(p.y, p.x) + uTime * 3.0;
    v = max(v, smoothstep(0.02, -0.02, length(p) - 0.15 * (0.62 + 0.38 * cos(a * 5.0))));
  }
  gl_FragColor = vec4(1.0, 0.88, 0.3, v * vLook.w);OUT }`;
/** Golden ring of a leader. */
export const CROWN = `void main() {
  float d = length(vU), a = atan(vU.y, vU.x) + uTime * 0.5, dash = smoothstep(0.1, 0.3, abs(sin(a * 5.0)));
  float ring = smoothstep(0.05, 0.02, abs(d - 0.9)) * dash + smoothstep(0.025, 0.0, abs(d - 0.76)) * 0.7;
  gl_FragColor = vec4(vTint, (ring + 0.1 * smoothstep(1.0, 0.6, d)) * vLook.w);OUT }`;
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


/** Glassy skin of an algae ball: green rim, clear middle, a highlight. */
export function algaShell(max: number): InstancedMesh {
  const m = new InstancedMesh(new SphereGeometry(1, 18, 12), new ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { uTime: pond.uTime },
    vertexShader: `varying vec3 vN, vE; void main() { vec4 p = modelViewMatrix * instanceMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * mat3(instanceMatrix) * normal); vE = normalize(-p.xyz); gl_Position = projectionMatrix * p; }`,
    fragmentShader: `varying vec3 vN, vE; void main() {
      vec3 n = normalize(vN); float f = 1.0 - clamp(dot(n, normalize(vE)), 0.0, 1.0);
      float shine = smoothstep(0.93, 0.97, dot(n, normalize(vec3(-0.45, 0.62, 0.64)))) + 0.35 * smoothstep(0.55, 0.95, dot(n, normalize(vec3(0.5, -0.6, 0.4))));
      vec3 c = mix(vec3(0.42, 0.86, 0.2), vec3(0.8, 1.0, 0.5), smoothstep(0.35, 0.9, f)) + shine;
      gl_FragColor = vec4(c, clamp(0.26 + 0.68 * pow(f, 1.6) + shine, 0.0, 1.0));${OUT} }`,
  }), max);
  m.frustumCulled = false;
  m.renderOrder = 1;
  m.count = 0;
  return m;
}

/** Burnt stone with fire in the cracks. */
export function meteorStone(): Mesh {
  const g = new IcosahedronGeometry(1, 4), p = g.attributes.position as BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + 0.11 * Math.sin(x * 3.1 + 1) * Math.cos(z * 2.7) + 0.09 * Math.sin(y * 4.3 + x * 2.2) - 0.05 * Math.abs(Math.sin(x * 7 + z * 5));
    p.setXYZ(i, x * k * 1.12, y * k * 0.86, z * k);
  }
  return new Mesh(g, new ShaderMaterial({
    uniforms: { uTime: pond.uTime },
    vertexShader: 'varying vec3 vP, vV; void main() { vP = position; vec4 q = modelViewMatrix * vec4(position, 1.0); vV = q.xyz; gl_Position = projectionMatrix * q; }',
    fragmentShader: `uniform float uTime; varying vec3 vP, vV;
      vec3 h(vec3 p) { p = vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6))); return fract(sin(p) * 43758.5453); }
      void main() {
        vec3 x = vP * 1.9, i = floor(x), f = fract(x); float a = 9.0, b = 9.0;
        for (int u = -1; u <= 1; u++) for (int v = -1; v <= 1; v++) for (int w = -1; w <= 1; w++) { vec3 o = vec3(float(u), float(v), float(w)); float d = length(o + h(i + o) - f); if (d < a) { b = a; a = d; } else if (d < b) b = d; }
        vec3 n = normalize(cross(dFdx(vV), dFdy(vV)));
        float torn = smoothstep(-0.35, 0.5, sin(vP.x * 3.7 + 1.0) * cos(vP.y * 4.1) + 0.6 * sin(vP.z * 5.3 + vP.x * 2.0));
        float crack = smoothstep(0.03 + 0.1 * torn, 0.0, b - a) * (0.25 + 0.75 * torn), hot = 0.75 + 0.25 * sin(uTime * 2.5 + vP.x * 4.0);
        vec3 c = mix(vec3(0.05, 0.035, 0.05), vec3(0.17, 0.12, 0.13), a) * (0.55 + 1.5 * max(0.0, dot(n, normalize(vec3(-0.4, 0.8, 0.5)))));
        c += vec3(1.0, 0.42, 0.1) * crack * hot + vec3(1.0, 0.85, 0.5) * crack * crack * crack * hot + vec3(0.6, 0.2, 0.05) * smoothstep(0.4, 0.0, b - a) * 0.5 * torn;
        gl_FragColor = vec4(c, 1.0);${OUT} }`,
  }));
}
