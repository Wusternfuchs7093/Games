import {
  AdditiveBlending, BackSide, BufferAttribute, BufferGeometry, Color, ConeGeometry, DirectionalLight, DodecahedronGeometry, Group, HemisphereLight,
  InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, PerspectiveCamera, PlaneGeometry, Points, Quaternion, Scene, ShaderMaterial, SphereGeometry, Vector3, type WebGLRenderer,
} from 'three';
import { clamp, damp, smooth } from '../core/math';
import { noise3, Rng } from '../core/rng';
import { Particles } from './ocean/particles';
import { disposeTree } from './renderer';

const OUT = '\n#include <colorspace_fragment>\n';
/** Moments of the opening scene, seconds. */
export const INTRO = { fly: 3.4, hit: 8.2, dive: 10.4, end: 12.4 } as const;
/** Place of the strike on the planet, seen from the camera. */
const TARGET = new Vector3(0.18, 0.2, 0.96).normalize();
const FROM = new Vector3(6.6, 3.7, 2.8);

const fbm = (x: number, y: number, z: number, seed: number) => noise3(x, y, z, seed) * 0.55 + noise3(x * 2.1, y * 2.1, z * 2.1, seed + 1) * 0.28 + noise3(x * 4.3, y * 4.3, z * 4.3, seed + 2) * 0.17;

function globe(): Mesh {
  const g = new SphereGeometry(1, 168, 104), p = g.attributes.position!, col = new Float32Array(p.count * 3), c = new Color(), v = new Vector3();
  const deep = new Color(0x1478a0), shoal = new Color(0x4fd0b8), sand = new Color(0xe9c27a), hill = new Color(0xc4703c), top = new Color(0x8c4a44), ice = new Color(0xfff3e0);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const h = fbm(v.x * 1.7 + 3, v.y * 1.7, v.z * 1.7, 41), land = h + 0.015 - 0.2 * smooth(0.55, 1, v.dot(TARGET));
    // Flat clay seas, raised lumpy land.
    const up = land > 0 ? 0.022 + 0.13 * land + 0.012 * noise3(v.x * 9, v.y * 9, v.z * 9, 5) : -0.004 + 0.006 * noise3(v.x * 6, v.y * 6, v.z * 6, 9);
    if (land <= 0) c.copy(shoal).lerp(deep, smooth(0, -0.24, land));
    else c.copy(sand).lerp(hill, smooth(0.02, 0.16, land)).lerp(top, smooth(0.2, 0.36, land));
    c.lerp(ice, smooth(0.86, 0.93, Math.abs(v.y) + 0.06 * noise3(v.x * 5, v.y * 5, v.z * 5, 3)));
    col.set([c.r, c.g, c.b], i * 3);
    v.multiplyScalar(1 + up);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.setAttribute('color', new BufferAttribute(col, 3));
  g.computeVertexNormals();
  return new Mesh(g, new MeshStandardMaterial({ vertexColors: true, roughness: 0.5 }));
}

function clouds(): InstancedMesh {
  const r = new Rng(12), n = 150, mesh = new InstancedMesh(new SphereGeometry(1, 9, 7), new MeshStandardMaterial({ color: 0xfff8ee, roughness: 1, emissive: 0x4a5560 }), n);
  const m = new Matrix4(), q = new Quaternion(), v = new Vector3(), z = new Vector3(0, 0, 1);
  let i = 0;
  while (i < n) {
    const a = r.range(0, 6.28), y = r.range(-0.75, 0.75), many = r.int(4, 8);
    for (let k = 0; k < many && i < n; k++, i++) {
      const b = a + (k - many / 2) * 0.075, w = Math.sqrt(1 - y * y), s = 0.03 + 0.05 * Math.sin(((k + 0.5) / many) * Math.PI) * r.range(0.7, 1.2);
      v.set(Math.sin(b) * w, y + r.range(-0.025, 0.025), Math.cos(b) * w).normalize();
      m.compose(v.clone().multiplyScalar(1.12), q.setFromUnitVectors(z, v), new Vector3(s * 1.5, s, s * 0.45));
      mesh.setMatrixAt(i, m);
    }
  }
  return mesh;
}

function air(): Mesh {
  const m = new Mesh(new SphereGeometry(1.24, 48, 32), new ShaderMaterial({
    side: BackSide, transparent: true, depthWrite: false, blending: AdditiveBlending,
    vertexShader: 'varying vec3 vN, vV, vW; void main() { vec4 q = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-q.xyz); vW = normal; gl_Position = projectionMatrix * q; }',
    fragmentShader: `varying vec3 vN, vV, vW; void main() {
      float f = pow(clamp(-dot(normalize(vN), normalize(vV)) * 1.95, 0.0, 1.0), 3.6);
      float day = 0.25 + 0.75 * smoothstep(-0.5, 0.6, dot(normalize(vW), normalize(vec3(-0.6, 0.5, 0.6))));
      gl_FragColor = vec4(vec3(0.32, 0.86, 0.95) * f * day * 0.55, 1.0); }`,
  }));
  m.renderOrder = 1;
  return m;
}

function stars(): Points<BufferGeometry, ShaderMaterial> {
  const r = new Rng(4), n = 900, pos = new Float32Array(n * 3), look = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const u = r.range(-1, 1), a = r.range(0, 6.28), k = Math.sqrt(1 - u * u), d = 60;
    pos.set([Math.cos(a) * k * d, u * d, Math.sin(a) * k * d], i * 3);
    look.set([r.chance(0.06) ? r.range(4, 6) : r.range(1.2, 2.8), r.range(0, 6.28), r.next()], i * 3);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('aLook', new BufferAttribute(look, 3));
  const p = new Points(g, new ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { uTime: { value: 0 }, uRatio: { value: 1 } },
    vertexShader: 'attribute vec3 aLook; uniform float uTime, uRatio; varying vec4 vC; void main() { vC = vec4(mix(vec3(1.0, 0.86, 0.68), vec3(0.72, 0.92, 1.0), aLook.z), 0.55 + 0.45 * sin(uTime * (0.6 + aLook.z) + aLook.y)); gl_PointSize = aLook.x * uRatio; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec4 vC; void main() { float d = length(gl_PointCoord * 2.0 - 1.0); gl_FragColor = vec4(vC.rgb, vC.a * smoothstep(1.0, 0.1, d));${OUT} }`,
  }));
  p.frustumCulled = false;
  return p;
}

/** Dark sky with a wide band of warm and teal dust. */
function sky(): Mesh {
  const m = new Mesh(new SphereGeometry(80, 32, 20), new ShaderMaterial({
    side: BackSide, depthWrite: false,
    vertexShader: 'varying vec3 vP; void main() { vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec3 vP;
      float h(vec3 p) { p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float n(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(h(i), h(i + vec3(1,0,0)), f.x), mix(h(i + vec3(0,1,0)), h(i + vec3(1,1,0)), f.x), f.y), mix(mix(h(i + vec3(0,0,1)), h(i + vec3(1,0,1)), f.x), mix(h(i + vec3(0,1,1)), h(i + vec3(1,1,1)), f.x), f.y), f.z); }
      void main() {
        float a = n(vP * 3.0) * 0.55 + n(vP * 7.0) * 0.3 + n(vP * 15.0) * 0.15;
        float band = exp(-pow(dot(vP, normalize(vec3(0.35, 0.85, 0.3))) * 2.4 + (a - 0.5) * 0.9, 2.0));
        vec3 c = mix(vec3(0.002, 0.004, 0.011), vec3(0.006, 0.017, 0.032), a);
        c += band * a * mix(vec3(0.01, 0.075, 0.1), vec3(0.15, 0.045, 0.035), smoothstep(0.35, 0.65, n(vP * 2.2 + 9.0))) * 0.7;
        gl_FragColor = vec4(c, 1.0);${OUT}
      }`,
  }));
  m.renderOrder = -3;
  return m;
}

function meteor(): { root: Group; tail: Mesh<ConeGeometry, ShaderMaterial>[] } {
  const root = new Group(), geo = new DodecahedronGeometry(0.12, 2), p = geo.attributes.position!, v = new Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    v.multiplyScalar(0.12 * (1 + 0.28 * noise3(v.x * 2.4, v.y * 2.4, v.z * 2.4, 6)));
    p.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  root.add(new Mesh(geo, new MeshStandardMaterial({ color: 0x5a3a34, emissive: 0xff5a1a, emissiveIntensity: 0.55, flatShading: true })));
  // The tail points along +Y of the group.
  const tail = [[0.17, 1.5, 0xff7a2a], [0.1, 0.9, 0xffe0a0]].map(([r, l, hex]) => {
    const c = new Mesh(new ConeGeometry(r, l, 24, 12, true).translate(0, l! / 2 - 0.06, 0), new ShaderMaterial({
      transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: { uTime: { value: 0 }, uC: { value: new Color(hex) }, uLen: { value: l } },
      vertexShader: 'uniform float uTime, uLen; varying float vH, vF; void main() { vec3 p = position; float h = p.y / uLen; p.xz *= sqrt(clamp((h + 0.07) * 7.0, 0.0, 1.0)) * (1.0 + 0.18 * h * sin(h * 26.0 - uTime * 22.0 + atan(p.x, p.z) * 3.0)); vH = h; vec4 q = modelViewMatrix * vec4(p, 1.0); vF = abs(dot(normalize(normalMatrix * normal), normalize(-q.xyz))); gl_Position = projectionMatrix * q; }',
      fragmentShader: 'uniform vec3 uC; varying float vH, vF; void main() { gl_FragColor = vec4(uC * pow(1.0 - clamp(vH, 0.0, 1.0), 1.6) * (0.35 + vF) * 1.1, 1.0); }',
    }));
    root.add(c);
    return c;
  });
  return { root, tail };
}

export type PlanetMode = 'title' | 'choice' | 'intro';

/** The planet Omma from space: background of the menu and the opening scene with the meteorite. */
export class PlanetScene {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(36, 1, 0.05, 200);
  mode: PlanetMode = 'title';
  /** Seconds since the opening scene began. */
  clock = 0;
  /** 0..1, white flash of the strike and the dive at the end. */
  flash = 0;
  private readonly world = new Group();
  private readonly globe = globe();
  private readonly clouds = clouds();
  private readonly stars = stars();
  private readonly moons: Mesh[] = [];
  private readonly rock = meteor();
  private readonly ring: Mesh<PlaneGeometry, ShaderMaterial>;
  private readonly scar: Mesh<PlaneGeometry, ShaderMaterial>;
  private readonly bits = new Particles(this.scene, Infinity);
  private time = 0;
  private hit = false;
  private shake = 0;
  private readonly eye = new Vector3(0, 0.25, 4.6);
  private readonly aim = new Vector3(-0.95, 0, 0);
  private wide = 1;

  constructor(private readonly renderer: WebGLRenderer) {
    const sun = new DirectionalLight(0xfff0d8, 3.1);
    sun.position.set(-4, 3.4, 4);
    this.scene.add(sky(), this.stars, sun, new HemisphereLight(0xaee4f0, 0x3a3050, 1.05), this.world);
    this.world.add(this.globe, this.clouds, air());
    for (const [r, hex] of [[0.17, 0xf3dcc0], [0.08, 0xd98a6a]] as const) {
      const m = new Mesh(new SphereGeometry(r, 24, 16), new MeshStandardMaterial({ color: hex, roughness: 0.95 }));
      const p = m.geometry.attributes.position!, v = new Vector3();
      for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); v.multiplyScalar(1 + 0.07 * noise3(v.x * 26, v.y * 26, v.z * 26, 8)); p.setXYZ(i, v.x, v.y, v.z); }
      m.geometry.computeVertexNormals();
      this.moons.push(m);
      this.world.add(m);
    }
    this.rock.root.visible = false;
    this.scene.add(this.rock.root);
    const plate = (fragment: string, size: number) => {
      const m = new Mesh(new PlaneGeometry(size, size), new ShaderMaterial({
        transparent: true, depthWrite: false, depthTest: false, blending: AdditiveBlending, uniforms: { uT: { value: 0 } },
        vertexShader: 'varying vec2 vU; void main() { vU = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: `uniform float uT; varying vec2 vU; void main() { ${fragment} }`,
      }));
      m.position.copy(TARGET).multiplyScalar(1.07);
      m.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), TARGET);
      m.renderOrder = 4;
      m.visible = false;
      this.scene.add(m);
      return m;
    };
    this.ring = plate(`float d = length(vU), r = 0.95 * (1.0 - exp(-uT * 1.7)), w = 0.05 + 0.05 * uT;
      float a = smoothstep(w, 0.0, abs(d - r)) + 0.6 * smoothstep(w, 0.0, abs(d - r * 0.62)) + 0.25 * smoothstep(r, 0.0, d);
      gl_FragColor = vec4(mix(vec3(1.0, 0.85, 0.55), vec3(0.4, 0.95, 1.0), smoothstep(0.2, 1.1, uT)) * a * exp(-uT * 1.25), 1.0);`, 2.3);
    this.scar = plate(`float d = length(vU), a = atan(vU.y, vU.x);
      float k = exp(-d * 5.0) * 1.7 + exp(-d * 2.4) * 0.45 * (0.6 + 0.4 * sin(a * 7.0 + sin(d * 12.0)));
      gl_FragColor = vec4(vec3(1.0, 0.5, 0.18) * k * smoothstep(1.0, 0.7, d) * min(1.0, uT * 9.0) * (0.45 + 0.55 * exp(-uT * 0.7)), 1.0);`, 0.95);
  }

  resize(w: number, h: number): void {
    this.wide = w / h;
    this.camera.aspect = this.wide;
    this.camera.updateProjectionMatrix();
    this.stars.material.uniforms.uRatio!.value = this.renderer.getPixelRatio();
    this.bits.resize(h, this.camera.fov);
  }

  play(): void {
    this.mode = 'intro';
    this.clock = 0;
    this.hit = false;
    this.flash = 0;
    this.ring.visible = this.scar.visible = false;
  }

  /** Returns to the calm planet. */
  rest(mode: PlanetMode): void {
    this.mode = mode;
    this.flash = 0;
    this.rock.root.visible = this.ring.visible = this.scar.visible = false;
  }

  update(dt: number): void {
    this.time += dt;
    const t = this.time, tall = this.wide < 1;
    this.stars.material.uniforms.uTime!.value = t;
    this.globe.rotation.y = this.mode === 'intro' ? damp(this.globe.rotation.y % 6.2832, 0, 2.2, dt) : this.globe.rotation.y + dt * 0.05;
    this.clouds.rotation.y += dt * 0.075;
    this.clouds.rotation.z = 0.15;
    this.moons.forEach((m, i) => {
      // In the opening scene the moons keep behind the planet.
      const a = this.mode === 'intro' ? 3.9 + i * 0.9 : t * (i ? 0.13 : 0.07) + i * 2.4 + 3.4, d = i ? 1.75 : 2.15;
      m.position.set(Math.cos(a) * d, Math.sin(a * 0.9 + i) * 0.35 + 0.3, Math.sin(a) * d);
    });

    const eye = new Vector3(), aim = new Vector3();
    if (this.mode === 'title') {
      // The planet stands to the right of the menu, or above it on an upright phone.
      eye.set(Math.sin(t * 0.08) * 0.25, 0.28, tall ? 7 : 4.4);
      aim.set(tall ? 0 : -0.92, tall ? -0.95 : 0, 0);
    } else if (this.mode === 'choice') {
      eye.set(0, 1.4, 5.2);
      aim.set(0, 1.55, 0);
    } else {
      this.clock += dt;
      this.intro(eye, aim, dt);
    }
    const k = this.mode === 'intro' && this.clock > INTRO.fly ? 7 : 1.8;
    const chase = this.mode === 'intro' && this.clock > INTRO.fly && !this.hit ? smooth(INTRO.fly, INTRO.fly + 1.1, this.clock) : 0;
    this.eye.lerp(eye, Math.max(chase, 1 - Math.exp(-k * dt)));
    this.aim.lerp(aim, Math.max(chase, 1 - Math.exp(-k * dt)));
    this.shake = Math.max(0, this.shake - dt);
    const j = this.shake * 0.06;
    this.camera.position.copy(this.eye).add(new Vector3(Math.sin(t * 61) * j, Math.cos(t * 53) * j, 0));
    this.camera.lookAt(this.aim);
    this.bits.update(dt);
  }

  private intro(eye: Vector3, aim: Vector3, dt: number): void {
    const c = this.clock, far = this.wide < 1 ? 1.7 : 1, r = this.rock;
    const land = TARGET.clone().multiplyScalar(1.03), way = land.clone().sub(FROM), dir = way.clone().normalize();
    const u = clamp((c - INTRO.fly + 1.4) / (INTRO.hit - INTRO.fly + 1.4), 0, 1);
    // Drifts in slowly and gains speed.
    const at = FROM.clone().addScaledVector(way, u ** 2.2);
    r.root.visible = c > INTRO.fly - 1.4 && !this.hit;
    r.root.position.copy(at);
    r.root.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), dir.clone().negate());
    r.root.children[0]!.rotation.set(c * 1.3, c * 0.9, 0);
    const heat = smooth(0.3, 0.95, u);
    for (const m of r.tail) { m.material.uniforms.uTime!.value = c; m.scale.set(1, 0.35 + 1.1 * heat, 1); }

    if (c < INTRO.fly) {
      eye.set(-0.5 + c * 0.12, 0.3, (5.4 - c * 0.2) * far);
      aim.set(0, 0, 0);
    } else if (!this.hit) {
      // Flies behind the rock and lets it run ahead.
      const lag = smooth(0.76, 0.99, u);
      eye.copy(at).addScaledVector(dir, -1.5 * far).add(new Vector3(-0.75, 0.05, 0.75)).lerp(new Vector3(-0.35, 0.55, 3.9 * far), lag);
      aim.copy(at).addScaledVector(dir, 1.1).lerp(new Vector3(0.05, 0.05, 0), lag * lag);
      if (r.root.visible) this.bits.burst(2, at, { kind: 0, color: 0xffb060, spread: 0.09, speed: 0.3, size: 0.03, life: 1.1, rise: 0 });
    }
    if (c >= INTRO.hit) {
      if (!this.hit) {
        this.hit = true;
        this.shake = 1.1;
        this.flash = 1;
        this.ring.visible = this.scar.visible = true;
        this.bits.burst(140, land, { kind: 0, color: 0xffc070, spread: 0.05, speed: 2.6, size: 0.035, life: 1.7, rise: 0 });
        this.bits.burst(90, land, { kind: 0, color: 0xbdf6ff, spread: 0.08, speed: 1.7, size: 0.03, life: 1.8, rise: 0 });
      }
      const s = c - INTRO.hit;
      this.ring.material.uniforms.uT!.value = this.scar.material.uniforms.uT!.value = s;
      const dive = smooth(INTRO.dive, INTRO.end, c);
      eye.set(-0.35, 0.55, 3.9 * far).lerp(TARGET.clone().multiplyScalar(1.35), dive);
      aim.set(0.05, 0.05, 0).lerp(TARGET, smooth(INTRO.dive - 0.8, INTRO.dive + 0.6, c));
    }
    this.flash = c >= INTRO.dive ? smooth(INTRO.dive + 0.7, INTRO.end, c) : Math.max(0, this.flash - dt * 1.5);
  }

  render(): void { this.renderer.render(this.scene, this.camera); }

  dispose(): void { disposeTree(this.scene); }
}
