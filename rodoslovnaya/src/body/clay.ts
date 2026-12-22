import type { V3 } from './shape';

export const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const unit = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]);
  return l > 1e-9 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 1, 0];
};
/** Rotates `v` around the unit axis `k`. */
export const turn = (v: V3, k: V3, angle: number): V3 => {
  const c = Math.cos(angle), s = Math.sin(angle), x = cross(k, v), d = dot(k, v) * (1 - c);
  return [v[0] * c + x[0] * s + k[0] * d, v[1] * c + x[1] * s + k[1] * d, v[2] * c + x[2] * s + k[2] * d];
};

export type Rgb = [number, number, number];
/** Colour and glow of one vertex. */
export interface Paint {
  c: Rgb;
  g: number;
}
export type Painter = Paint | ((u: number, v: number, p: V3) => Paint);
/** Two bones and the weight of the second one. */
export type Bind = [number, number, number];

/** One cross-section of a lofted shape: centre and two scaled half-axes. */
export interface Station {
  c: V3;
  x: V3;
  y: V3;
}

/** Collects vertices of the whole creature into one mesh, so that it costs one draw call. */
export class Clay {
  readonly pos: number[] = [];
  readonly col: number[] = [];
  readonly glow: number[] = [];
  readonly skin: number[] = [];
  readonly weight: number[] = [];
  readonly index: number[] = [];
  /** When set, everything is mirrored to the other side. */
  mirror = false;

  get triangles(): number {
    return this.index.length / 3;
  }

  private vertex(p: V3, paint: Paint, b: Bind): number {
    this.pos.push(this.mirror ? -p[0] : p[0], p[1], p[2]);
    this.col.push(paint.c[0], paint.c[1], paint.c[2]);
    this.glow.push(paint.g);
    this.skin.push(b[0], b[1], 0, 0);
    this.weight.push(1 - b[2], b[2], 0, 0);
    return this.pos.length / 3 - 1;
  }

  /**
   * A closed-around surface through rows of points. `centre(row)` tells which side is inside.
   * `wrapU` joins the last row to the first one, `wrapV` joins the ends of every row.
   */
  sheet(
    rows: V3[][], centre: (row: number) => V3, paint: Painter, bind: Bind | ((u: number) => Bind),
    wrapV = true, wrapU = false,
  ): void {
    const nu = rows.length, nv = rows[0]!.length;
    const base = this.pos.length / 3;
    const start = this.index.length;
    for (let i = 0; i < nu; i++) {
      const u = i / (nu - 1);
      const b = typeof bind === 'function' ? bind(u) : bind;
      for (let j = 0; j < nv; j++) {
        const p = rows[i]![j]!;
        this.vertex(p, typeof paint === 'function' ? paint(u, wrapV ? j / nv : j / (nv - 1), p) : paint, b);
      }
    }
    const iu = wrapU ? nu : nu - 1, iv = wrapV ? nv : nv - 1;
    let facing = 0;
    for (let i = 0; i < iu; i++) {
      const c = centre(i);
      const r0 = rows[i]!, r1 = rows[(i + 1) % nu]!;
      for (let j = 0; j < iv; j++) {
        const k = (j + 1) % nv, i1 = (i + 1) % nu;
        const a = base + i * nv + j, b = base + i * nv + k, d = base + i1 * nv + j, e = base + i1 * nv + k;
        const n = cross(add(r1[j]!, r0[j]!, -1), add(r0[k]!, r0[j]!, -1));
        facing += dot(n, add(r0[j]!, c, -1));
        this.index.push(a, d, b, b, d, e);
      }
    }
    // Turn the triangles so that they face away from the inside.
    if (facing < 0 !== this.mirror) {
      for (let i = start; i < this.index.length; i += 3) {
        const t = this.index[i + 1]!;
        this.index[i + 1] = this.index[i + 2]!;
        this.index[i + 2] = t;
      }
    }
  }

  /** Elliptic cross-sections joined into one body. */
  loft(stations: Station[], sides: number, paint: Painter, bind: Bind | ((u: number) => Bind), closed = false): void {
    const rows = stations.map((s) => Array.from({ length: sides }, (_, j): V3 => {
      const a = (j / sides) * Math.PI * 2, c = Math.cos(a), d = Math.sin(a);
      return [s.c[0] + s.x[0] * c + s.y[0] * d, s.c[1] + s.x[1] * c + s.y[1] * d, s.c[2] + s.x[2] * c + s.y[2] * d];
    }));
    this.sheet(rows, (i) => stations[i]!.c, paint, bind, true, closed);
  }

  /** Ellipsoid with half-axes x, y, z; its poles lie on z. */
  blob(c: V3, x: V3, y: V3, z: V3, rows: number, sides: number, paint: Painter, bind: Bind): void {
    const st: Station[] = [];
    for (let i = 0; i <= rows; i++) {
      const f = (i / rows) * Math.PI, s = Math.max(0.001, Math.sin(f));
      st.push({ c: add(c, z, Math.cos(f)), x: scale(x, s), y: scale(y, s) });
    }
    this.loft(st, sides, paint, bind);
  }

  /** Round tube through points; a radius near zero closes the end. */
  tube(points: V3[], radii: number[], sides: number, paint: Painter, bind: Bind | ((u: number) => Bind), closed = false): void {
    const n = points.length;
    let side: V3 | null = null;
    const st = points.map((c, i): Station => {
      const p = points[closed ? (i + n - 1) % n : Math.max(0, i - 1)]!;
      const q = points[closed ? (i + 1) % n : Math.min(n - 1, i + 1)]!;
      const d = unit(add(q, p, -1));
      const ref: V3 = side ?? (Math.abs(d[1]) < 0.8 ? [0, 1, 0] : [1, 0, 0]);
      side = unit(add(ref, d, -dot(ref, d)));
      return { c, x: scale(side, radii[i]!), y: scale(cross(d, side), radii[i]!) };
    });
    this.loft(st, sides, paint, bind, closed);
  }
}
