import { CURRENT } from '../../config/ocean';
import { smooth } from '../../core/math';
import { floorAt, type Point } from './terrain';

/** Middle lines of the streams. Each one flows from the first point to the last one. */
const ROUTES: [number, number][][] = [
  // From the reef down into the kelp and to the abyss.
  [[-60, -215], [-110, -150], [-120, -70], [-70, 0], [-60, 80], [-110, 160], [-60, 230]],
  // And back up on the other side.
  [[60, 235], [150, 180], [190, 90], [150, 0], [180, -90], [130, -170], [50, -210]],
  // A short cut through the middle.
  [[-150, 40], [-60, 45], [40, 30], [130, 60]],
];
const STEP = 4;

export interface Stream { points: Point[] }

const spline = (a: number, b: number, c: number, d: number, t: number) =>
  0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3);

export const STREAMS: Stream[] = ROUTES.map((r) => {
  const points: Point[] = [];
  for (let i = 0; i < r.length - 1; i++) {
    const [a, b, c, d] = [r[Math.max(0, i - 1)]!, r[i]!, r[i + 1]!, r[Math.min(r.length - 1, i + 2)]!];
    const n = Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) / STEP);
    for (let k = 0; k < n; k++) {
      const x = spline(a[0], b[0], c[0], d[0], k / n), z = spline(a[1], b[1], c[1], d[1], k / n);
      points.push({ x, y: 0, z });
    }
  }
  // Streams run well above the sea bed and never leave the water.
  for (const p of points) p.y = Math.min(-6, floorAt(p.x, p.z) + 13);
  for (let k = 0; k < 30; k++) {
    for (let i = 1; i < points.length - 1; i++) points[i]!.y = (points[i - 1]!.y + points[i]!.y * 2 + points[i + 1]!.y) / 4;
  }
  return { points };
});

/** Speed of the water at a place. */
export function flowAt(x: number, y: number, z: number): { x: number; y: number; z: number; power: number } {
  let best = Infinity, bx = 0, by = 0, bz = 0, ends = 1;
  for (const { points } of STREAMS) for (let i = 0; i < points.length - 1; i++) {
    const p = points[i]!;
    const d = (p.x - x) ** 2 + (p.y - y) ** 2 + (p.z - z) ** 2;
    if (d < best) {
      const q = points[i + 1]!, l = Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z) || 1;
      best = d;
      bx = (q.x - p.x) / l;
      by = (q.y - p.y) / l;
      bz = (q.z - p.z) / l;
      ends = smooth(0, 4, i) * (1 - smooth(points.length - 6, points.length - 2, i));
    }
  }
  const power = (1 - smooth(CURRENT.radius * 0.45, CURRENT.radius, Math.sqrt(best))) * ends;
  const v = power * CURRENT.speed;
  return { x: bx * v, y: by * v, z: bz * v, power };
}
