import { BODY } from '../config/body';
import { clamp, lerp } from '../core/math';
import { noise3 } from '../core/rng';
import type { Genome } from '../genome/types';

export type V3 = [number, number, number];

export interface AxisPoint {
  y: number;
  z: number;
  /** Half height and half width of the cross-section. */
  h: number;
  w: number;
  /** Direction from nose to tail, unit length. */
  ty: number;
  tz: number;
}

const STEPS = 96;
const cr = (a: number, b: number, c: number, d: number, t: number): number => {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (3 * b - a - 3 * c + d) * t3);
};

/**
 * Smooth body surface of a genome. The nose is at t = 0 and looks along +Z, the tail ends at t = 1.
 * Pure mathematics: both the mesh and the editor read the surface from here.
 */
export class BodyShape {
  readonly length: number;
  private readonly pts: AxisPoint[] = [];
  private readonly seed: number;

  constructor(g: Genome) {
    this.seed = g.seed;
    const s = g.spine;
    const n = s.length;
    const at = (i: number) => s[clamp(i, 0, n - 1)]!;
    const raw: { y: number; z: number; r: number; f: number; d: number }[] = [];
    const sub = 16;
    for (let i = 0; i < n - 1; i++) {
      for (let k = 0; k < sub + (i === n - 2 ? 1 : 0); k++) {
        const t = k / sub;
        const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
        raw.push({
          y: cr(a.y, b.y, c.y, d.y, t),
          z: cr(a.z, b.z, c.z, d.z, t),
          r: Math.max(BODY.minRadius * 0.8, cr(a.r, b.r, c.r, d.r, t)),
          f: clamp(cr(a.flat, b.flat, c.flat, d.flat, t), BODY.minFlat, BODY.maxFlat),
          d: 0,
        });
      }
    }
    // Round caps extend the ends along the first and the last segment.
    const cap = (p: typeof raw[number], q: typeof raw[number], len: number, front: boolean) => {
      const dz = p.z - q.z, dy = p.y - q.y, l = Math.hypot(dz, dy) || 1;
      const out: typeof raw = [];
      for (let k = 1; k <= 12; k++) {
        const u = Math.sin((k / 12) * (Math.PI / 2));
        out.push({ y: p.y + (dy / l) * len * u, z: p.z + (dz / l) * len * u, r: p.r * Math.sqrt(Math.max(0, 1 - u * u)), f: p.f, d: 0 });
      }
      return front ? out.reverse() : out;
    };
    const first = raw[0]!, last = raw[raw.length - 1]!;
    const head = cap(first, raw[2]!, first.r * 0.95, true);
    const tail = cap(last, raw[raw.length - 3]!, last.r * 1.3, false);
    const line = [...head, ...raw, ...tail];
    for (let i = 1; i < line.length; i++) {
      const p = line[i]!, q = line[i - 1]!;
      p.d = q.d + Math.hypot(p.y - q.y, p.z - q.z);
    }
    this.length = line[line.length - 1]!.d;
    let j = 0;
    for (let i = 0; i <= STEPS; i++) {
      const d = (i / STEPS) * this.length;
      while (j < line.length - 2 && line[j + 1]!.d < d) j++;
      const p = line[j]!, q = line[j + 1]!;
      const k = clamp((d - p.d) / (q.d - p.d || 1), 0, 1);
      const r = lerp(p.r, q.r, k);
      this.pts.push({ y: lerp(p.y, q.y, k), z: lerp(p.z, q.z, k), h: r, w: r * lerp(p.f, q.f, k), ty: 0, tz: -1 });
    }
    for (let i = 0; i <= STEPS; i++) {
      const p = this.pts[Math.max(0, i - 2)]!, q = this.pts[Math.min(STEPS, i + 2)]!;
      const l = Math.hypot(q.y - p.y, q.z - p.z) || 1;
      this.pts[i]!.ty = (q.y - p.y) / l;
      this.pts[i]!.tz = (q.z - p.z) / l;
    }
  }

  axis(t: number): AxisPoint {
    const f = clamp(t, 0, 1) * STEPS;
    const i = Math.min(STEPS - 1, Math.floor(f));
    const k = f - i, p = this.pts[i]!, q = this.pts[i + 1]!;
    const ty = lerp(p.ty, q.ty, k), tz = lerp(p.tz, q.tz, k), l = Math.hypot(ty, tz) || 1;
    return { y: lerp(p.y, q.y, k), z: lerp(p.z, q.z, k), h: lerp(p.h, q.h, k), w: lerp(p.w, q.w, k), ty: ty / l, tz: tz / l };
  }

  /** Point on the surface; positive angles go down the +X side. */
  point(t: number, a: number, grow = 0): V3 {
    const p = this.axis(t);
    const s = Math.sin(a), c = Math.cos(a);
    // Up vector of the cross-section, perpendicular to the axis.
    const uy = -p.tz, uz = p.ty;
    const x0 = s * p.w, u0 = c * p.h;
    const sx = Math.abs(x0) * 3.1;
    const dent = 1 + BODY.dent * (
      noise3(sx, (p.y + uy * u0) * 3.1, (p.z + uz * u0) * 3.1, this.seed) +
      0.45 * noise3(sx * 2.3, (p.y + uy * u0) * 7.2, (p.z + uz * u0) * 7.2, this.seed + 5));
    const x = x0 * dent + s * grow, u = u0 * dent + c * grow;
    return [x, p.y + uy * u, p.z + uz * u];
  }

  normal(t: number, a: number): V3 {
    const e = 0.012;
    const t0 = Math.max(0.002, t - e), t1 = Math.min(0.998, t + e);
    const p = this.point(t0, a), q = this.point(t1, a), r = this.point(clamp(t, 0.004, 0.996), a - 0.09), s = this.point(clamp(t, 0.004, 0.996), a + 0.09);
    const ax = q[0] - p[0], ay = q[1] - p[1], az = q[2] - p[2];
    const bx = s[0] - r[0], by = s[1] - r[1], bz = s[2] - r[2];
    let nx = by * az - bz * ay, ny = bz * ax - bx * az, nz = bx * ay - by * ax;
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-9) return [Math.sin(a), Math.cos(a), 0];
    nx /= l; ny /= l; nz /= l;
    // Point away from the axis.
    const c = this.axis(t), o = this.point(t, a);
    if (nx * o[0] + ny * (o[1] - c.y) + nz * (o[2] - c.z) < 0) { nx = -nx; ny = -ny; nz = -nz; }
    return [nx, ny, nz];
  }

  /** Lowest point of the cross-section. */
  bottom(t: number): number {
    const p = this.axis(t);
    return p.y - p.h * Math.abs(p.tz);
  }

  /** t of the point on the axis closest to a position along Z. */
  tAtZ(z: number): number {
    let best = 0, d = Infinity;
    for (let i = 0; i <= STEPS; i++) {
      const e = Math.abs(this.pts[i]!.z - z);
      if (e < d) { d = e; best = i / STEPS; }
    }
    return best;
  }
}
