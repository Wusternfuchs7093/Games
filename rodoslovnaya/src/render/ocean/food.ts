import {
  BufferAttribute, BufferGeometry, Color, ConeGeometry, InstancedMesh, Matrix4, MeshLambertMaterial, OctahedronGeometry, Quaternion,
  SphereGeometry, Vector3, type Scene,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { FoodKind } from '../../config/ocean';
import type { Food } from '../../stages/ocean/food';
import { sea } from './materials';

const MAX = 180;
const paint = (g: BufferGeometry, hex: number, shine = 0): BufferGeometry => {
  const out = g.index ? g.toNonIndexed() : g, c = new Color(hex), n = out.attributes.position!.count;
  out.deleteAttribute('uv');
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  out.setAttribute('color', new BufferAttribute(col, 3));
  out.setAttribute('aShine', new BufferAttribute(new Float32Array(n).fill(shine), 1));
  return out;
};
const ball = (r: number, x: number, y: number, z: number, hex: number, shine = 0, s: [number, number, number] = [1, 1, 1], d = 7) =>
  paint(new SphereGeometry(r, d, Math.max(4, d - 3)).scale(...s).translate(x, y, z), hex, shine);

function berries(): BufferGeometry {
  return mergeGeometries([
    ball(0.17, 0, 0, 0, 0xffd21f, 0.25), ball(0.13, 0.17, 0.08, 0.04, 0xffc21a, 0.25), ball(0.12, -0.12, 0.13, 0.08, 0xffe04a, 0.25), ball(0.11, 0.02, 0.05, -0.17, 0xffb81f, 0.25),
    paint(new ConeGeometry(0.05, 0.3, 5).translate(0, -0.24, 0), 0x5fae4a),
  ]);
}

/** A round creature with one eye. */
function plankton(): BufferGeometry {
  return mergeGeometries([
    ball(0.12, 0, 0, 0, 0xfff3d8, 0.8), ball(0.05, 0.02, 0.02, 0.095, 0x2a1a2c, 0, [1, 1, 0.6], 6), ball(0.018, 0.0, 0.045, 0.125, 0xffffff, 0.5, [1, 1, 1], 4),
    ...[0, 1, 2, 3].map((i) => paint(new ConeGeometry(0.018, 0.15, 4).rotateX(-1.4).translate(0, 0, -0.16).rotateZ(i * 1.57).translate(0, 0, 0), 0xffc9a8, 0.4)),
  ]);
}

function smallFish(): BufferGeometry {
  const body = new SphereGeometry(0.2, 9, 6).scale(0.55, 0.85, 1.5);
  const tail = new ConeGeometry(0.17, 0.26, 4).rotateX(Math.PI / 2).scale(0.18, 1.15, 1).translate(0, 0, -0.38);
  const fin = new ConeGeometry(0.1, 0.18, 4).scale(0.18, 1, 1.4).translate(0, 0.2, -0.04);
  const eyes = [1, -1].flatMap((s) => [
    ball(0.075, 0.085 * s, 0.05, 0.17, 0xffffff, 0, [0.8, 1, 1], 6), ball(0.045, 0.125 * s, 0.05, 0.195, 0x1c1420, 0, [0.7, 1, 1], 5),
  ]);
  return mergeGeometries([paint(body, 0xffffff), paint(tail, 0xffd9a0), paint(fin, 0xffd9a0), ...eyes]);
}

function crystal(): BufferGeometry {
  return mergeGeometries([
    paint(new OctahedronGeometry(0.3).scale(0.75, 1.5, 0.75), 0x7df6ff, 1),
    paint(new OctahedronGeometry(0.16).scale(0.8, 1.6, 0.8).rotateZ(0.6).translate(0.26, -0.16, 0.05), 0xff9df2, 1),
    paint(new OctahedronGeometry(0.14).scale(0.8, 1.7, 0.8).rotateZ(-0.7).translate(-0.24, -0.2, -0.05), 0xffe98a, 1),
  ]);
}

const FISH = [0xff7a4d, 0xffc53d, 0x4dc3ff, 0xff6fa5, 0x9be15d].map((h) => new Color(h));
const WHITE = new Color(1, 1, 1);

function material(wiggle: boolean): MeshLambertMaterial {
  const m = new MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uTime: sea.uTime, uDark: sea.uDark });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aShine;\nvarying float vShine;\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvShine = aShine;${wiggle
        ? '\ntransformed.x += sin(uTime * 13.0 + instanceMatrix[3].x * 3.0 + transformed.z * 7.0) * 0.07 * smoothstep(0.15, -0.5, transformed.z);' : ''}`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vShine;\nuniform float uDark;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * (0.12 + vShine * (0.35 + 0.6 * uDark));');
  };
  return m;
}

const pos = new Vector3(), scl = new Vector3(), rot = new Quaternion(), up = new Vector3(0, 1, 0), m4 = new Matrix4();

/** Draws all food with one call per kind. */
export class FoodView {
  private readonly sets: Record<FoodKind, InstancedMesh>;
  /** Food on the way into the mouth. */
  private readonly flying: { f: Food; t: number }[] = [];

  constructor(scene: Scene) {
    const plain = material(false);
    const set = (g: BufferGeometry, m = plain) => {
      const i = new InstancedMesh(g, m, MAX);
      i.frustumCulled = false;
      // Makes sure that the colour buffer exists from the first frame.
      i.setColorAt(0, WHITE);
      scene.add(i);
      return i;
    };
    this.sets = { berry: set(berries()), plankton: set(plankton()), fish: set(smallFish(), material(true)), crystal: set(crystal()) };
  }

  swallow(kind: FoodKind, at: { x: number; y: number; z: number }): void {
    this.flying.push({ f: { id: '', kind, x: at.x, y: at.y, z: at.z, hx: at.x, hy: at.y, hz: at.z, heading: 0, phase: 1, fear: 0, pull: 0 }, t: 1 });
  }

  update(list: readonly Food[], time: number, dt: number, mouth: { x: number; y: number; z: number }): void {
    for (let i = this.flying.length - 1; i >= 0; i--) {
      const q = this.flying[i]!, k = 1 - Math.exp(-20 * dt);
      q.t -= dt * 7;
      q.f.x += (mouth.x - q.f.x) * k;
      q.f.y += (mouth.y - q.f.y) * k;
      q.f.z += (mouth.z - q.f.z) * k;
      if (q.t <= 0) this.flying.splice(i, 1);
    }
    const n: Record<FoodKind, number> = { berry: 0, plankton: 0, fish: 0, crystal: 0 };
    const draw = (f: Food, size: number) => {
      const i = n[f.kind], set = this.sets[f.kind];
      if (i >= MAX) return;
      n[f.kind]++;
      const beat = Math.sin(time * 2.2 + f.phase);
      pos.set(f.x, f.y, f.z);
      let yaw = f.phase + time * 0.3, k = 1;
      if (f.kind === 'berry') { pos.y += beat * 0.06; k = 1.15 + beat * 0.05; }
      else if (f.kind === 'fish') { yaw = f.heading; k = 0.9 + (f.phase % 7) * 0.06; }
      else if (f.kind === 'crystal') { yaw = time * 0.8 + f.phase; pos.y += beat * 0.12; k = 1.2; }
      else yaw = f.phase + Math.sin(time * 0.7 + f.phase) * 1.5;
      // Everything breathes a little: taller and thinner, then back.
      k *= size;
      const q = f.kind === 'fish' ? 0 : beat * 0.06;
      set.setMatrixAt(i, m4.compose(pos, rot.setFromAxisAngle(up, yaw), scl.set(k * (1 - q), k * (1 + q), k * (1 - q))));
      if (f.kind === 'fish') set.setColorAt(i, FISH[Math.abs(Math.round(f.hz / 9)) % FISH.length]!);
    };
    for (const q of this.flying) draw(q.f, Math.max(0.05, q.t));
    for (const f of list) draw(f, 1);
    for (const kind of Object.keys(n) as FoodKind[]) {
      const s = this.sets[kind];
      s.count = n[kind];
      s.visible = n[kind] > 0;
      s.instanceMatrix.needsUpdate = true;
      if (kind === 'fish') s.instanceColor!.needsUpdate = true;
    }
  }
}
