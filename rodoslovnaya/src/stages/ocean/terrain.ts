import { OCEAN } from '../../config/ocean';
import { clamp, lerp, smooth } from '../../core/math';
import { hash3, noise3, Rng } from '../../core/rng';

/** Boulder: an ellipsoid turned around the vertical axis. */
export interface Rock {
  x: number; y: number; z: number;
  rx: number; ry: number; rz: number;
  yaw: number;
  seed: number;
}

export const CELL = 40;
const SEED = 91;

/** Height of the sea bed, negative under water. South (z < 0) is shallow, north is the abyss. */
export function floorAt(x: number, z: number): number {
  const s = (z + OCEAN.half) / (OCEAN.half * 2);
  const wave = 0.05 * Math.sin(x / 55) + 0.04 * noise3(x / 90, 0, z / 90, SEED);
  const k = s + wave;
  let depth = k < 0.34 ? lerp(13, 27, k / 0.34) : k < 0.62 ? lerp(27, 66, (k - 0.34) / 0.28) : lerp(66, 112, smooth(0.62, 0.92, k));
  // A canyon winds from the reef down into the dark.
  const mid = 60 * Math.sin(z / 70);
  const canyon = Math.exp(-(((x - mid) / 20) ** 2)) * smooth(-150, -60, z) * (1 - smooth(90, 200, z));
  depth += 26 * canyon;
  depth += 5 * noise3(x / 34, 1, z / 34, SEED + 1) + 1.5 * noise3(x / 11, 2, z / 11, SEED + 2);
  // Shores close the map on every side.
  const edge = Math.max(Math.abs(x), Math.abs(z));
  depth = lerp(depth, -6, smooth(OCEAN.half - 32, OCEAN.half - 4, edge));
  // A calm hollow for the nest.
  const nest = Math.hypot(x - OCEAN.nest.x, z - OCEAN.nest.z);
  depth = lerp(17, depth, smooth(5, 20, nest));
  return -Math.min(OCEAN.maxDepth - 2, depth);
}

const cells = new Map<string, Rock[]>();

/** Rocks of one map cell; always the same for the same cell. */
export function rocksOf(cx: number, cz: number): Rock[] {
  const key = `${cx},${cz}`;
  let list = cells.get(key);
  if (list) return list;
  list = [];
  const r = new Rng(Math.floor(hash3(cx, 7, cz, SEED) * 2 ** 31));
  const put = (x: number, y: number, z: number, rx: number, ry: number, rz: number) => {
    // The nest stays open.
    if (Math.hypot(x - OCEAN.nest.x, z - OCEAN.nest.z) < 13 + Math.max(rx, rz)) return;
    list!.push({ x, y, z, rx, ry, rz, yaw: r.range(0, Math.PI), seed: r.int(1, 9999) });
  };
  const at = () => [(cx + r.range(0.12, 0.88)) * CELL, (cz + r.range(0.12, 0.88)) * CELL] as const;
  const n = r.int(2, 5);
  for (let i = 0; i < n; i++) {
    const [x, z] = at(), f = floorAt(x, z), k = r.range(1.3, 4.6);
    put(x, f + k * 0.25, z, k * r.range(0.9, 1.5), k * r.range(0.6, 1.2), k * r.range(0.9, 1.4));
  }
  if (r.chance(0.42)) {
    // A tall pillar of stacked stones.
    const [x, z] = at(), f = floorAt(x, z);
    if (f < -16) {
      const h = Math.min(-f - 7, r.range(8, 24)), w = r.range(2, 4);
      const m = Math.ceil(h / (w * 0.75));
      for (let i = 0; i <= m; i++) {
        const u = i / m, q = w * (1.45 - 0.75 * Math.sin(u * 2.2)) * r.range(0.85, 1.15);
        put(x + r.range(-0.6, 0.6), f + h * u, z + r.range(-0.6, 0.6), q, w * r.range(0.95, 1.35), q * r.range(0.85, 1.15));
      }
    }
  }
  if (r.chance(0.3)) {
    // A stone arch to swim through.
    const [x, z] = at(), f = floorAt(x, z);
    if (f < -14) {
      const w = r.range(5, 9), h = r.range(6, 10), a = r.range(0, Math.PI);
      for (let i = 0; i <= 14; i++) {
        const q = (i / 14) * Math.PI, k = r.range(1.4, 2.3);
        put(x + Math.cos(a) * Math.cos(q) * w, f + Math.sin(q) * h, z + Math.sin(a) * Math.cos(q) * w, k, k * 1.1, k);
      }
    }
  }
  cells.set(key, list);
  return list;
}

function rockDistance(k: Rock, x: number, y: number, z: number): number {
  const c = Math.cos(k.yaw), s = Math.sin(k.yaw), dx = x - k.x, dz = z - k.z;
  const px = c * dx - s * dz, py = y - k.y, pz = s * dx + c * dz;
  const a = Math.hypot(px / k.rx, py / k.ry, pz / k.rz);
  const b = Math.hypot(px / k.rx ** 2, py / k.ry ** 2, pz / k.rz ** 2);
  return b < 1e-6 ? -Math.min(k.rx, k.ry, k.rz) : (a * (a - 1)) / b;
}

/** Approximate distance to the nearest solid thing; negative inside. */
export function solidAt(x: number, y: number, z: number): number {
  let d = (y - floorAt(x, z)) * 0.72;
  const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    for (const k of rocksOf(cx + i, cz + j)) {
      const reach = Math.max(k.rx, k.ry, k.rz);
      if (Math.abs(k.x - x) > reach + d || Math.abs(k.z - z) > reach + d) continue;
      d = Math.min(d, rockDistance(k, x, y, z));
    }
  }
  return d;
}

export interface Point { x: number; y: number; z: number }

/** Pushes a ball out of rocks and the sea bed. Returns true when it touched something. */
export function pushOut(p: Point, radius: number): boolean {
  let hit = false;
  for (let i = 0; i < 4; i++) {
    const d = solidAt(p.x, p.y, p.z);
    if (d >= radius) break;
    hit = true;
    const e = 0.15;
    let nx = solidAt(p.x + e, p.y, p.z) - solidAt(p.x - e, p.y, p.z);
    let ny = solidAt(p.x, p.y + e, p.z) - solidAt(p.x, p.y - e, p.z);
    let nz = solidAt(p.x, p.y, p.z + e) - solidAt(p.x, p.y, p.z - e);
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-6) { nx = 0; ny = 1; nz = 0; } else { nx /= l; ny /= l; nz /= l; }
    const k = radius - d + 0.01;
    p.x += nx * k;
    p.y += ny * k;
    p.z += nz * k;
  }
  const lim = OCEAN.half - 6;
  p.x = clamp(p.x, -lim, lim);
  p.z = clamp(p.z, -lim, lim);
  return hit;
}

/**
 * How far one can go from `from` along a unit direction before coming closer than `margin` to a rock.
 * Used by the camera.
 */
export function freeWay(from: Point, dx: number, dy: number, dz: number, far: number, margin: number): number {
  let t = 0;
  for (let i = 0; i < 60 && t < far; i++) {
    const d = solidAt(from.x + dx * t, from.y + dy * t, from.z + dz * t) - margin;
    if (d < 0.01) return Math.max(0, t - 0.05);
    // The field is only approximate, so steps are kept short of it.
    t += Math.max(0.05, d * 0.6);
  }
  return Math.min(t, far);
}

/** 0 in open water, 1 deep inside a kelp grove. */
export function coverAt(x: number, y: number, z: number): number {
  const f = floorAt(x, z);
  const grove = kelpAt(x, z);
  return grove > 0 && y < f + kelpHeight(f) ? smooth(0, 0.35, grove) : 0;
}

export function kelpAt(x: number, z: number): number {
  const f = floorAt(x, z);
  if (f > -20 || f < -62) return 0;
  if (Math.hypot(x - OCEAN.nest.x, z - OCEAN.nest.z) < 25) return 0;
  return Math.max(0, noise3(x / 26, 9, z / 26, SEED + 5) * 1.4 - 0.12);
}

export const kelpHeight = (floor: number): number => clamp(-floor * 0.62, 9, 24);
