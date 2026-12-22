import {
  AdditiveBlending, BackSide, BufferAttribute, BufferGeometry, Color, DoubleSide, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial,
  OctahedronGeometry, PlaneGeometry, Quaternion, Scene, ShaderMaterial, SphereGeometry, Vector3,
} from 'three';
import { CURRENT } from '../../config/ocean';
import { Rng } from '../../core/rng';
import { STREAMS } from '../../stages/ocean/currents';
import type { Point } from '../../stages/ocean/terrain';
import { sea } from './materials';

const RIPPLE = `
  float ripple(vec2 p, float t) {
    float v = 0.0;
    for (int i = 0; i < 3; i++) {
      float k = float(i);
      p += vec2(sin(p.y * 1.1 + t * (0.8 + k * 0.2) + k * 2.0), cos(p.x * 1.25 - t * (0.7 + k * 0.15))) * 0.6;
      v += 0.5 + 0.5 * sin(p.x * 1.3 + p.y);
    }
    return v / 3.0;
  }`;
/** Shader colours are linear; this turns them into what the screen expects. */
const OUT = '\n#include <colorspace_fragment>\n';

/** Backdrop: water in three tones, or the sky of Omma above the surface. */
class Dome {
  readonly colors = { uTop: { value: new Color() }, uMid: { value: new Color() }, uLow: { value: new Color() } };
  readonly mesh = new Mesh(new SphereGeometry(300, 24, 16), new ShaderMaterial({
    side: BackSide, depthWrite: false, fog: false, uniforms: this.colors,
    vertexShader: 'varying float vY; void main() { vY = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 uTop, uMid, uLow; varying float vY;
      void main() { gl_FragColor = vec4(vY > 0.0 ? mix(uMid, uTop, smoothstep(0.02, 0.85, vY)) : mix(uMid, uLow, smoothstep(0.0, 0.8, -vY)), 1.0); ${OUT} }`,
  }));
  constructor() { this.mesh.renderOrder = -3; this.mesh.frustumCulled = false; }
}

function surface(): Mesh {
  const g = new PlaneGeometry(420, 420, 60, 60);
  g.rotateX(-Math.PI / 2);
  const m = new Mesh(g, new ShaderMaterial({
    side: DoubleSide, uniforms: { uTime: sea.uTime, uFog: sea.uFog, uFogFar: sea.uFogFar },
    vertexShader: `uniform float uTime; varying vec3 vW;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        w.y += 0.12 * sin(w.x * 0.35 + uTime * 1.1) + 0.1 * cos(w.z * 0.42 - uTime * 0.9);
        vW = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: `uniform float uTime, uFogFar; uniform vec3 uFog; varying vec3 vW; ${RIPPLE}
      void main() {
        float d = length(vW - cameraPosition), r = ripple(vW.xz * 0.45, uTime), s = ripple(vW.zx * 2.3 + 7.0, uTime * 1.3);
        vec3 c;
        if (cameraPosition.y < vW.y) {
          // Seen from below: a bright moving ceiling with a window right above.
          float win = smoothstep(0.35, 0.95, (vW.y - cameraPosition.y) / d);
          c = mix(uFog * 1.25, vec3(0.62, 0.97, 0.92), clamp(pow(r, 2.5) * 1.1 + win * 0.35, 0.0, 1.0));
          c = mix(c, uFog, smoothstep(uFogFar * 0.25, uFogFar, d));
        } else {
          c = mix(vec3(0.02, 0.42, 0.52), vec3(0.16, 0.74, 0.76), r);
          c += smoothstep(0.72, 0.88, s * 0.62 + r * 0.38) * 0.45;
          c = mix(c, uFog, smoothstep(40.0, 200.0, d));
        }
        gl_FragColor = vec4(c, 1.0); ${OUT}
      }`,
  }));
  m.renderOrder = -1;
  return m;
}

/** Sun rays: soft strips that always stand around the camera. */
function shafts(): Mesh {
  const r = new Rng(9), n = 22, pos: number[] = [], at: number[] = [], idx: number[] = [];
  for (let i = 0; i < n; i++) {
    const x = r.range(0, 46), z = r.range(0, 46), w = r.range(0.7, 2.6), s = r.range(0, 9);
    for (const [u, v] of [[-1, 0], [1, 0], [-1, 1], [1, 1]] as const) { pos.push(u, v, w); at.push(x, z, s); }
    idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('aAt', new BufferAttribute(new Float32Array(at), 3));
  g.setIndex(idx);
  const m = new Mesh(g, new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide, uniforms: { uTime: sea.uTime, uSun: sea.uSun },
    vertexShader: `attribute vec3 aAt; uniform float uTime; varying vec2 vU; varying float vA;
      void main() {
        vec2 c = cameraPosition.xz + mod(aAt.xy - cameraPosition.xz, 46.0) - 23.0;
        vec3 right = normalize(vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0]));
        float y = -position.y * 34.0;
        vec3 w = vec3(c.x, y, c.y) + right * position.x * position.z * (1.0 + position.y * 0.8) + vec3(0.42, 0.0, 0.3) * y;
        float d = distance(w.xz, cameraPosition.xz);
        vU = position.xy;
        vA = (0.55 + 0.45 * sin(uTime * 0.6 + aAt.z)) * smoothstep(3.0, 9.0, d) * smoothstep(30.0, 18.0, d);
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
      }`,
    fragmentShader: `uniform float uSun; varying vec2 vU; varying float vA;
      void main() {
        float a = pow(1.0 - vU.x * vU.x, 2.0) * smoothstep(1.0, 0.15, vU.y) * smoothstep(0.0, 0.06, vU.y);
        gl_FragColor = vec4(vec3(0.75, 1.0, 0.9) * a * vA * uSun * 0.2, 1.0);
      }`,
  }));
  m.frustumCulled = false;
  m.renderOrder = 4;
  return m;
}

/** Bright dashes that run along the currents. */
class Streaks {
  private readonly n = 150;
  readonly mesh = new InstancedMesh(new OctahedronGeometry(1, 0), new MeshBasicMaterial({ color: 0xd8fff6, transparent: true, opacity: 0.42, depthWrite: false }), this.n);
  private readonly items: { s: number; u: number; dx: number; dy: number; size: number }[] = [];

  constructor() {
    const r = new Rng(31);
    this.mesh.frustumCulled = false;
    for (let i = 0; i < this.n; i++) {
      const a = r.range(0, 6.28), d = CURRENT.radius * Math.sqrt(r.next()) * 0.85;
      this.items.push({ s: -1, u: 0, dx: Math.cos(a) * d, dy: Math.sin(a) * d * 0.8, size: r.range(0.6, 1.5) });
    }
  }

  update(dt: number, at: Point): void {
    // Parts of the streams around the camera.
    const near: [number, number][] = [];
    STREAMS.forEach((s, i) => s.points.forEach((p, k) => {
      if (k < s.points.length - 1 && Math.hypot(p.x - at.x, p.y - at.y, p.z - at.z) < 46) near.push([i, k]);
    }));
    this.mesh.visible = near.length > 0;
    if (!near.length) return;
    this.items.forEach((q, i) => {
      const pts = STREAMS[q.s]?.points;
      q.u += (CURRENT.speed * 1.5 * dt) / 4;
      const k = Math.floor(q.u), p = pts?.[k], b = pts?.[k + 1];
      if (!p || !b || Math.hypot(p.x - at.x, p.z - at.z) > 50) {
        const [s, u] = near[(i * 37 + Math.floor(q.u * 13)) % near.length]!;
        q.s = s;
        q.u = u + ((i * 0.618) % 1);
        this.mesh.setMatrixAt(i, HIDE);
        return;
      }
      const t = q.u - k;
      dir.set(b.x - p.x, b.y - p.y, b.z - p.z);
      pos.set(p.x, p.y, p.z).addScaledVector(dir, t);
      dir.normalize();
      side.set(dir.z, 0, -dir.x).normalize();
      pos.addScaledVector(side, q.dx);
      pos.y = Math.min(-0.4, pos.y + q.dy);
      m4.compose(pos, rot.setFromUnitVectors(FORWARD, dir), scl.set(0.022, 0.022, q.size));
      this.mesh.setMatrixAt(i, m4);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
const HIDE = new Matrix4().makeScale(0, 0, 0), FORWARD = new Vector3(0, 0, 1);
const dir = new Vector3(), side = new Vector3(), pos = new Vector3(), scl = new Vector3(), rot = new Quaternion(), m4 = new Matrix4();

interface Tone { d: number; top: number; mid: number; low: number; sky: number; ground: number; sun: number; fill: number; far: number }
const TONES: Tone[] = [
  { d: 0, top: 0x9af7ea, mid: 0x3fcfcd, low: 0x1b93a6, sky: 0xdcfaf4, ground: 0x5fb0b0, sun: 1.7, fill: 1.45, far: 72 },
  { d: 22, top: 0x63dcdc, mid: 0x22a5be, low: 0x136c96, sky: 0xc4f5f4, ground: 0x3f8fae, sun: 1.35, fill: 1.4, far: 64 },
  { d: 48, top: 0x3a96d0, mid: 0x175c9e, low: 0x0c2f68, sky: 0x9fd0f5, ground: 0x385f9a, sun: 0.8, fill: 1.25, far: 52 },
  { d: 78, top: 0x123a6c, mid: 0x0a2148, low: 0x040c22, sky: 0x6f8fd8, ground: 0x2a2c60, sun: 0.22, fill: 0.75, far: 40 },
  { d: 120, top: 0x081a3a, mid: 0x050f28, low: 0x020612, sky: 0x5a70c0, ground: 0x221f4c, sun: 0.08, fill: 0.5, far: 34 },
];
const SKY: Omit<Tone, 'd'> = { top: 0x63b9ea, mid: 0xffeed4, low: 0x3cc0c8, sky: 0xffffff, ground: 0x7fd0cc, sun: 2.2, fill: 1.5, far: 230 };

export interface Tint { sky: Color; ground: Color; sun: number; fill: number }
const ca = new Color(), cb = new Color();

/** Everything that makes water look like water. */
export class Water {
  readonly tint: Tint = { sky: new Color(), ground: new Color(), sun: 1, fill: 1 };
  private readonly dome = new Dome();
  private readonly top = surface();
  private readonly rays = shafts();
  private readonly streaks = new Streaks();
  private readonly moons: Mesh[];

  constructor(scene: Scene) {
    // The two moons of Omma can be seen in a jump.
    this.moons = [[-90, 80, 190, 13, 0xfff1d2], [-45, 105, 180, 6, 0xf3c9a4]].map(([x, y, z, r, c]) => {
      const m = new Mesh(new SphereGeometry(r, 20, 14), new MeshBasicMaterial({ color: c!, fog: false }));
      m.userData.at = new Vector3(x, y, z);
      return m;
    });
    scene.add(this.dome.mesh, this.top, this.rays, this.streaks.mesh, ...this.moons);
  }

  update(dt: number, cam: Vector3): void {
    sea.uTime.value += dt;
    const above = cam.y > 0.05, d = Math.max(0, -cam.y);
    let i = 0;
    while (i < TONES.length - 2 && d > TONES[i + 1]!.d) i++;
    const a = above ? SKY : TONES[i]!, b = above ? SKY : TONES[i + 1]!;
    const k = above ? 0 : Math.min(1, (d - TONES[i]!.d) / (TONES[i + 1]!.d - TONES[i]!.d));
    const c = (key: 'top' | 'mid' | 'low' | 'sky' | 'ground', out: Color) => out.copy(ca.set(a[key])).lerp(cb.set(b[key]), k);
    const n = (key: 'sun' | 'fill' | 'far') => a[key] + (b[key] - a[key]) * k;
    c('top', this.dome.colors.uTop.value);
    c('mid', this.dome.colors.uMid.value);
    c('low', this.dome.colors.uLow.value);
    c('sky', this.tint.sky);
    c('ground', this.tint.ground);
    this.tint.sun = n('sun');
    this.tint.fill = n('fill');
    sea.uFog.value.copy(this.dome.colors.uMid.value);
    sea.uFogFar.value = n('far');
    sea.uSun.value = above ? 0.8 : Math.max(0, Math.min(0.8, 1 - d / 52));
    sea.uDark.value = above ? 0 : Math.max(0, Math.min(1, (d - 38) / 40));
    this.dome.mesh.position.copy(cam);
    this.top.position.set(Math.round(cam.x / 7) * 7, 0, Math.round(cam.z / 7) * 7);
    this.top.visible = d < 70;
    this.rays.visible = !above && sea.uSun.value > 0.03;
    for (const m of this.moons) {
      m.visible = above;
      m.position.copy(cam).add(m.userData.at as Vector3);
    }
    this.streaks.update(dt, cam);
  }
}
