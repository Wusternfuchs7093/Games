import { BODY, MESH, WALK } from '../config/body';
import { clamp, lerp, smooth } from '../core/math';
import { finPairs, isPaired } from '../genome/genome';
import type { Genome } from '../genome/types';
import type { BodyShape, V3 } from './shape';

/** Position of spine bone `i` along the body. */
export const boneT = (i: number): number => i / (MESH.spineBones - 1);

export interface LegPlan {
  pair: number;
  side: 1 | -1;
  uid: number;
  /** Where the leg leaves the body. */
  t: number;
  hip: V3;
  /** Resting foot position relative to the creature. */
  homeX: number;
  homeZ: number;
  thigh: number;
  shin: number;
  /** Height of the ankle above the sole. */
  ankle: number;
  thickness: number;
  size: number;
  width: number;
  /** Offset in the step cycle. */
  phase: number;
  /** Knee direction: 1 forward, -1 backward. */
  knee: 1 | -1;
}

export interface Stance {
  mode: 'legs' | 'drag' | 'crawl';
  /** Height of every spine bone when standing on the ground. */
  spineY: number[];
  legs: LegPlan[];
  /** How far a foot may travel to each side of its home. */
  stride: number;
}

const PHASES: Record<number, [number, number][]> = {
  1: [[0, 0.5]],
  2: [[0, 0.5], [0.5, 0]],
  3: [[0, 0.5], [0.5, 0], [0, 0.5]],
};

/**
 * Decides how a body stands. Leg length follows from the body, so any set of limbs can carry any body:
 * one front pair drags the tail, one rear pair balances, no limbs means crawling.
 */
export function planStance(g: Genome, shape: BodyShape): Stance {
  const pairs = finPairs(g).filter(isPaired);
  const floor = (t: number) => -shape.bottom(clamp(t, 0.1, 0.9));

  let mean = 0;
  for (const v of g.spine) mean += v.r / g.spine.length;

  if (pairs.length === 0) {
    const spineY = Array.from({ length: MESH.spineBones }, (_, i) => {
      const t = boneT(i);
      return shape.axis(t).y + floor(t) + 0.16 * (1 - smooth(0.02, 0.3, t));
    });
    return { mode: 'crawl', spineY, legs: [], stride: 0 };
  }

  const roots = pairs.map((p) => {
    // Limbs always leave the body from the side or below, never from the back.
    const a = clamp(p.a, Math.PI * 0.5, Math.PI * 0.8);
    const hip = shape.point(p.t, a, -shape.axis(p.t).h * 0.3);
    const want = (0.24 + 0.85 * mean) * (0.45 + 0.75 * p.size);
    return { p, hip, z: shape.axis(p.t).z, lift: want - hip[1] };
  });
  let base = 0;
  let slope = 0;
  const mz = roots.reduce((s, r) => s + r.z, 0) / roots.length;
  const ml = roots.reduce((s, r) => s + r.lift, 0) / roots.length;
  const varZ = roots.reduce((s, r) => s + (r.z - mz) ** 2, 0);
  if (roots.length > 1 && varZ > 0.05) {
    slope = clamp(roots.reduce((s, r) => s + (r.z - mz) * (r.lift - ml), 0) / varZ, -0.25, 0.25);
  }
  base = ml - slope * mz;

  const only = roots.length === 1 ? pairs[0]!.t : null;
  const drags = only !== null && only < 0.56;
  const line = (t: number) => base + slope * shape.axis(t).z;
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    if (drags && t > only! + 0.08) break;
    base += Math.max(0, WALK.bellyClearance - (shape.bottom(t) + line(t)));
  }
  for (const r of roots) base += Math.max(0, 0.26 + 0.2 * mean - (r.hip[1] + line(r.p.t)));

  const lift = (t: number) => (drags && t > only! ? lerp(line(t), floor(t) + 0.01, smooth(only!, 0.93, t)) : line(t));
  const spineY = Array.from({ length: MESH.spineBones }, (_, i) => shape.axis(boneT(i)).y + lift(boneT(i)));

  const legs: LegPlan[] = [];
  let stride = Infinity;
  roots.forEach(({ p, hip }, pair) => {
    const thickness = clamp((0.05 + 0.055 * p.width) * (0.6 + 0.4 * p.size) + 0.07 * mean, 0.05, 0.19);
    const ankle = thickness * 0.75;
    const out = 0.06 + 0.1 * p.size + thickness * 0.5;
    const height = hip[1] + lift(p.t) - ankle;
    const dist = Math.hypot(height, out);
    const length = dist * WALK.slack;
    stride = Math.min(stride, WALK.strideUse * Math.sqrt((0.97 * length) ** 2 - dist ** 2));
    for (const side of [1, -1] as const) {
      legs.push({
        pair, side, uid: p.uid, t: p.t,
        hip: [hip[0] * side, hip[1], hip[2]],
        homeX: (hip[0] + out) * side,
        homeZ: hip[2],
        thigh: length * 0.5, shin: length * 0.5, ankle, thickness,
        size: p.size, width: p.width,
        phase: PHASES[pairs.length]![pair]![side === 1 ? 0 : 1],
        knee: pairs.length > 1 && pair === 0 ? -1 : 1,
      });
    }
  });
  return { mode: drags ? 'drag' : 'legs', spineY, legs, stride: Math.max(stride, BODY.minRadius * 0.5) };
}
