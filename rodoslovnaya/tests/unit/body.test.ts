import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { MESH } from '../../src/config/body';
import { PART_LIST } from '../../src/config/parts';
import { makeRig, SwimRig, WalkRig, type Motion } from '../../src/body/motion';
import { BONES, limbBone, sculpt } from '../../src/body/sculpt';
import { canCarry, defaultGenome, makePart } from '../../src/genome/genome';
import { randomGenome } from '../../src/genome/random';
import { computeStats } from '../../src/genome/stats';
import type { Form, Genome } from '../../src/genome/types';

const FORMS: Form[] = ['water', 'land'];
const bodies = Array.from({ length: 50 }, (_, i) => randomGenome(i * 104729 + 3));
const DT = 1 / 60;

/** Real sole position in the world, computed forward from the leg bones. */
function sole(rig: WalkRig, i: number, m: Motion): Vector3 {
  const { leg } = rig.feet[i]!;
  const b = limbBone(leg.pair, leg.side, 1);
  const ankle = new Vector3(0, -leg.shin, 0).applyQuaternion(rig.pose.rot[b]!).add(rig.pose.pos[b]!);
  return ankle.applyQuaternion(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), m.heading)).add(new Vector3(m.x, m.y - leg.ankle, m.z));
}

function drive(g: Genome, seconds: number, speedAt: (t: number) => number, turnAt: (t: number) => number, each: (m: Motion, rig: WalkRig, t: number) => void): void {
  const rig = new WalkRig(sculpt(g, { form: 'land', detail: 'far' }));
  const m: Motion = { x: 0, y: 0, z: 0, heading: 0, speed: 0, turn: 0 };
  for (let t = 0; t < seconds; t += DT) {
    m.speed += Math.max(-6 * DT, Math.min(6 * DT, speedAt(t) - m.speed));
    m.turn += Math.max(-8 * DT, Math.min(8 * DT, turnAt(t) - m.turn));
    m.heading += m.turn * DT;
    m.x += Math.sin(m.heading) * m.speed * DT;
    m.z += Math.cos(m.heading) * m.speed * DT;
    rig.update(DT, m);
    each(m, rig, t);
  }
}

describe('body of 50 random creatures', () => {
  it('builds a valid mesh within the triangle budget', () => {
    let worstNear = 0, worstFar = 0;
    for (const g of bodies) for (const form of FORMS) for (const detail of ['near', 'far'] as const) {
      const b = sculpt(g, { form, detail });
      const verts = b.position.length / 3;
      for (const a of [b.position, b.color, b.glow, b.skinWeight]) expect(a.every(Number.isFinite)).toBe(true);
      expect(b.index.every((i) => i < verts)).toBe(true);
      expect(b.skinIndex.every((i) => i < BONES.count)).toBe(true);
      for (let i = 0; i < verts; i++) expect(b.skinWeight[i * 4]! + b.skinWeight[i * 4 + 1]!).toBeCloseTo(1, 4);
      if (detail === 'near') worstNear = Math.max(worstNear, b.triangles);
      else worstFar = Math.max(worstFar, b.triangles);
    }
    console.log('triangles, worst of random bodies', worstNear, worstFar);
    expect(worstNear).toBeLessThanOrEqual(MESH.nearTriangles);
    expect(worstFar).toBeLessThanOrEqual(MESH.farTriangles);
  });

  it('keeps the budget for the heaviest sets of parts', () => {
    let near = 0, far = 0;
    for (let shift = 0; shift < PART_LIST.length; shift++) {
      const g = defaultGenome();
      const list = [...PART_LIST.slice(shift), ...PART_LIST.slice(0, shift)];
      for (const d of list) while (canCarry(g, d.kind)) g.parts.push(makePart(g, d.kind, d.t + Math.random() * 0.1));
      for (const p of g.parts) p.level = 3;
      for (const form of FORMS) {
        near = Math.max(near, sculpt(g, { form, detail: 'near' }).triangles);
        far = Math.max(far, sculpt(g, { form, detail: 'far' }).triangles);
      }
    }
    console.log('triangles, heaviest sets', near, far);
    expect(near).toBeLessThanOrEqual(MESH.nearTriangles);
    expect(far).toBeLessThanOrEqual(MESH.farTriangles);
  });

  it('gives the same mesh for the same genome', () => {
    for (const g of bodies.slice(0, 8)) {
      expect(sculpt(g, { form: 'water', detail: 'near' }).position).toEqual(sculpt(structuredClone(g), { form: 'water', detail: 'near' }).position);
    }
  });

  it('moves in both forms without broken numbers', () => {
    for (const g of bodies) for (const form of FORMS) {
      const rig = makeRig(sculpt(g, { form, detail: 'far' }));
      const m: Motion = { x: 0, y: 0, z: 0, heading: 0, speed: computeStats(g, form).speed, turn: 0.7 };
      for (let i = 0; i < 240; i++) {
        m.heading += m.turn * DT;
        m.x += Math.sin(m.heading) * m.speed * DT;
        m.z += Math.cos(m.heading) * m.speed * DT;
        rig.update(DT, m);
      }
      for (const p of rig.pose.pos) expect(Math.abs(p.x) + Math.abs(p.y) + Math.abs(p.z)).toBeLessThan(12);
      for (const q of rig.pose.rot) expect(q.length()).toBeCloseTo(1, 3);
    }
  });

  it('really bends while swimming and keeps its length', () => {
    for (const g of bodies) {
      const b = sculpt(g, { form: 'water', detail: 'far' });
      const rig = new SwimRig(b);
      let left = 0, right = 0;
      for (let i = 0; i < 300; i++) {
        rig.update(DT, { x: 0, y: 0, z: 0, heading: 0, speed: 3, turn: 0 });
        const x = rig.pose.pos[BONES.tail - 1]!.x;
        left = Math.min(left, x);
        right = Math.max(right, x);
        for (let k = 1; k < BONES.tail; k++) {
          const a = b.rest[k - 1]!, c = b.rest[k]!;
          expect(rig.pose.pos[k]!.distanceTo(rig.pose.pos[k - 1]!)).toBeCloseTo(Math.hypot(a[1] - c[1], a[2] - c[2]), 5);
        }
      }
      expect(right - left).toBeGreaterThan(b.shape.length * 0.06);
    }
  });

  it('does not slide planted feet', () => {
    let worst = 0, total = 0, walked = 0;
    for (const g of bodies) {
      const top = computeStats(g, 'land').speed;
      const last: (Vector3 | null)[] = [];
      drive(g, 9, (t) => (t < 1 ? 0 : t < 7 ? top * (t % 2 < 1 ? 1 : 0.5) : 0), (t) => (t > 3 && t < 6 ? 1 : 0), (m, rig) => {
        walked += m.speed * DT;
        rig.feet.forEach((f, i) => {
          const p = sole(rig, i, m);
          if (!f.swinging && last[i]) {
            const d = p.distanceTo(last[i]!);
            worst = Math.max(worst, d);
            total += d;
          }
          last[i] = f.swinging ? null : p;
        });
      });
    }
    console.log('foot slide: worst per frame', worst.toFixed(4), 'm, total', total.toFixed(2), 'of', walked.toFixed(0), 'm walked');
    expect(worst).toBeLessThan(0.02);
    expect(total / walked).toBeLessThan(0.01);
  });

  it('keeps the belly above the ground and the feet on it', () => {
    for (const g of bodies) {
      const b = sculpt(g, { form: 'land', detail: 'far' });
      drive(g, 4, () => 1, () => 0.4, (_m, rig) => {
        if (b.stance.mode === 'legs') {
          for (let i = 1; i < 9; i++) {
            const t = i / 9;
            expect(rig.pose.pos[i]!.y - (b.shape.axis(t).y - b.shape.bottom(t))).toBeGreaterThan(-0.02);
          }
        }
        for (const f of rig.feet) expect(f.y).toBe(0);
      });
    }
  });

  it('comes to rest after stopping', () => {
    for (const g of bodies) {
      const seen: number[] = [];
      drive(g, 6, (t) => (t < 2 ? 1.5 : 0), () => 0, (_m, rig, t) => {
        if (t > 5) seen.push(rig.feet.filter((f) => f.swinging).length);
      });
      expect(Math.max(...seen)).toBe(0);
    }
  });
});
