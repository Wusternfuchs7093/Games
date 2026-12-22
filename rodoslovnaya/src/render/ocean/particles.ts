import { BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, Points, ShaderMaterial, type Scene } from 'three';
import { Rng } from '../../core/rng';
import { sea } from './materials';

const POOL = 240, MOTES = 260;
const FRAG = `
  varying vec4 vC; varying float vKind;
  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float d = length(p);
    if (d > 1.0) discard;
    if (vKind > 0.5) {
      // Bubble: a bright rim and two highlights.
      float rim = smoothstep(0.62, 0.9, d) * smoothstep(1.0, 0.92, d);
      float spot = smoothstep(0.24, 0.1, length(p - vec2(-0.36, -0.4))) + 0.5 * smoothstep(0.14, 0.05, length(p - vec2(0.42, 0.38)));
      gl_FragColor = vec4(vC.rgb, vC.a * clamp(rim * 0.95 + spot + 0.1, 0.0, 1.0));
    } else gl_FragColor = vec4(vC.rgb, vC.a * smoothstep(1.0, 0.25, d));
    #include <colorspace_fragment>
  }`;

interface Bit { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; size: number; kind: number; c: Color; rise: number }

/** Bubbles, crumbs and sparks from a fixed pool, plus dust that hangs in the water. */
export class Particles {
  private readonly bits: Bit[] = Array.from({ length: POOL }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 1, size: 0, kind: 0, c: new Color(), rise: 0 }));
  private readonly points: Points<BufferGeometry, ShaderMaterial>;
  private readonly dust: Points<BufferGeometry, ShaderMaterial>;
  private readonly rng = new Rng(77);
  private next = 0;
  private readonly scale = { value: 400 };

  /** `surface` is the height where bubbles burst. */
  constructor(scene: Scene, private readonly surface = 0) {
    const g = new BufferGeometry();
    for (const [name, n] of [['position', 3], ['aC', 4], ['aSK', 2]] as const) g.setAttribute(name, new BufferAttribute(new Float32Array(POOL * n), n).setUsage(DynamicDrawUsage));
    this.points = new Points(g, new ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { uScale: this.scale },
      vertexShader: `attribute vec4 aC; attribute vec2 aSK; uniform float uScale; varying vec4 vC; varying float vKind;
        void main() { vC = aC; vKind = aSK.y; vec4 q = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * q; gl_PointSize = min(160.0, aSK.x * uScale / max(0.2, -q.z)); }`,
      fragmentShader: FRAG,
    }));
    const d = new BufferGeometry(), at = new Float32Array(MOTES * 3), r = new Rng(5);
    for (let i = 0; i < at.length; i++) at[i] = r.range(0, 26);
    d.setAttribute('position', new BufferAttribute(at, 3));
    this.dust = new Points(d, new ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { uScale: this.scale, uTime: sea.uTime },
      vertexShader: `uniform float uScale, uTime; varying vec4 vC; varying float vKind;
        void main() {
          vec3 w = position + vec3(sin(uTime * 0.2 + position.y), uTime * 0.12, cos(uTime * 0.17 + position.x));
          w = cameraPosition + mod(w - cameraPosition, 26.0) - 13.0;
          vec4 q = viewMatrix * vec4(w, 1.0);
          float d = -q.z;
          vKind = 0.0;
          vC = vec4(0.86, 1.0, 0.94, 0.5 * smoothstep(0.8, 3.0, d) * smoothstep(13.0, 7.0, d) * step(w.y, -0.2));
          gl_Position = projectionMatrix * q;
          gl_PointSize = 0.045 * uScale / max(0.2, d);
        }`,
      fragmentShader: FRAG,
    }));
    this.points.frustumCulled = this.dust.frustumCulled = false;
    this.points.renderOrder = 5;
    this.dust.renderOrder = 5;
    scene.add(this.points);
    if (surface === 0) scene.add(this.dust);
  }

  resize(height: number, fov: number): void { this.scale.value = height / (2 * Math.tan((fov * Math.PI) / 360)) * 2; }

  /** Throws a handful of particles. `kind` 1 is a bubble, 0 a soft crumb. */
  burst(n: number, p: { x: number; y: number; z: number }, o: { kind: 0 | 1; color: number; spread: number; speed: number; size: number; life: number; rise?: number }): void {
    const r = this.rng;
    for (let i = 0; i < n; i++) {
      const b = this.bits[this.next++ % POOL]!, a = r.range(0, 6.28), u = r.range(-1, 1), k = Math.sqrt(1 - u * u);
      const dx = Math.cos(a) * k, dz = Math.sin(a) * k, v = o.speed * r.range(0.3, 1), s = o.spread * r.range(0.2, 1);
      Object.assign(b, {
        x: p.x + dx * s, y: p.y + u * s, z: p.z + dz * s, vx: dx * v, vy: u * v, vz: dz * v,
        max: o.life * r.range(0.6, 1.2), size: o.size * r.range(0.45, 1.2), kind: o.kind, rise: o.rise ?? (o.kind ? 1.5 : 0),
      });
      b.life = b.max;
      b.c.set(o.color);
    }
  }

  update(dt: number): void {
    const g = this.points.geometry, pos = g.attributes.position!, col = g.attributes.aC!, sk = g.attributes.aSK!;
    this.bits.forEach((b, i) => {
      if (b.life > 0) {
        b.life -= dt;
        const k = Math.exp(-2.6 * dt);
        b.vx *= k;
        b.vz *= k;
        b.vy = b.rise + (b.vy - b.rise) * k;
        b.x += (b.vx + (b.kind ? 0.25 * Math.sin(b.life * 9 + i) : 0)) * dt;
        b.y += b.vy * dt;
        b.z += b.vz * dt;
        // Bubbles end at the surface, drops above it fall back.
        if (b.kind && b.y > this.surface) b.life = 0;
      }
      const u = Math.max(0, b.life / b.max);
      pos.setXYZ(i, b.x, b.y, b.z);
      col.setXYZW(i, b.c.r, b.c.g, b.c.b, u > 0 ? Math.min(1, u * 3) : 0);
      sk.setXY(i, u > 0 ? b.size * (0.6 + 0.4 * Math.min(1, (1 - u) * 6)) : 0, b.kind);
    });
    pos.needsUpdate = col.needsUpdate = sk.needsUpdate = true;
  }
}
