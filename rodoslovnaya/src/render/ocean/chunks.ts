import { BufferAttribute, BufferGeometry, Group, IcosahedronGeometry, Mesh, type Material, type Scene } from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { OCEAN } from '../../config/ocean';
import { clamp, lerp, smooth } from '../../core/math';
import { hash3, noise3, Rng } from '../../core/rng';
import { CELL, floorAt, kelpAt, kelpHeight, rocksOf, type Rock } from '../../stages/ocean/terrain';
import { groundMaterial, softMaterial } from './materials';

type Rgb = [number, number, number];
type P3 = [number, number, number];
const linear = (v: number) => ((v / 255) ** 2.2);
const rgb = (h: number): Rgb => [linear(h >> 16), linear((h >> 8) & 255), linear(h & 255)];
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const dim = (a: Rgb, k: number): Rgb => [a[0] * k, a[1] * k, a[2] * k];

const SAND = rgb(0xf0d9a4), SAND2 = rgb(0xd9b784), SILT = rgb(0x6f8fa8), ABYSS = rgb(0x4a4c78);
const STONE = [rgb(0xb58a9c), rgb(0x8f7fae), rgb(0xc09a7c)], DEEP_STONE = [rgb(0x5d6fa6), rgb(0x57508f)], MOSS = rgb(0x67c2a0);
const CORAL = [rgb(0xf2667f), rgb(0xf79a4b), rgb(0xf6cf4e), rgb(0xc96fd6), rgb(0x59c9c0)];
const SHINE = [rgb(0x6cf0e6), rgb(0xf08af0), rgb(0x9cf07a)];
const GRASS = rgb(0x3fae6a), GRASS2 = rgb(0xb6e06a), KELP = rgb(0x5a8f2f), KELP2 = rgb(0xc5d650);

/** Collects triangles of one map cell. */
class Sheet {
  readonly pos: number[] = [];
  readonly col: number[] = [];
  readonly extra: number[] = [];
  readonly idx: number[] = [];

  get size(): number { return this.pos.length / 3; }

  vertex(p: P3, c: Rgb, extra = 0): number {
    this.pos.push(...p);
    this.col.push(...c);
    this.extra.push(extra);
    return this.size - 1;
  }

  tube(a: P3, b: P3, r0: number, r1: number, sides: number, c0: Rgb, c1: Rgb, shine = 0, cap = true, inside = false): void {
    const s = this.size, d: P3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d) || 1;
    const n: P3 = [d[0] / l, d[1] / l, d[2] / l];
    const u: P3 = Math.abs(n[1]) > 0.9 ? [1, 0, 0] : [n[2], 0, -n[0]], ul = Math.hypot(...u);
    u[0] /= ul; u[2] /= ul;
    const v: P3 = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
    for (const [c, r, color] of [[a, r0, c0], [b, r1, c1]] as const) for (let i = 0; i < sides; i++) {
      const q = (i / sides) * Math.PI * 2, x = Math.cos(q) * r, y = Math.sin(q) * r;
      this.vertex([c[0] + u[0] * x + v[0] * y, c[1] + u[1] * x + v[1] * y, c[2] + u[2] * x + v[2] * y], color, shine);
    }
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      if (inside) this.idx.push(s + i, s + sides + i, s + j, s + j, s + sides + i, s + sides + j);
      else this.idx.push(s + i, s + j, s + sides + i, s + j, s + sides + j, s + sides + i);
    }
    if (cap) {
      const t = this.vertex([b[0] + n[0] * r1 * 0.6, b[1] + n[1] * r1 * 0.6, b[2] + n[2] * r1 * 0.6], c1, shine);
      for (let i = 0; i < sides; i++) this.idx.push(s + sides + i, s + sides + ((i + 1) % sides), t);
    }
  }

  ball(c: P3, r: P3, fine: boolean, paint: (p: P3) => { c: Rgb; at?: number }, shine = 0, yaw = 0): void {
    const ball = fine ? BALL2 : BALL1, s = this.size, cy = Math.cos(yaw), sy = Math.sin(yaw);
    for (let i = 0; i < ball.pos.length; i += 3) {
      const p: P3 = [ball.pos[i]!, ball.pos[i + 1]!, ball.pos[i + 2]!];
      const q = paint(p), k = q.at ?? 1, x = p[0] * r[0] * k, y = p[1] * r[1] * k, z = p[2] * r[2] * k;
      this.vertex([c[0] + cy * x + sy * z, c[1] + y, c[2] - sy * x + cy * z], q.c, shine);
    }
    for (const i of ball.idx) this.idx.push(s + i);
  }

  geometry(extra: string): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.col), 3));
    g.setAttribute(extra, new BufferAttribute(new Float32Array(this.extra), 1));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    return g;
  }
}

const unitBall = (detail: number) => {
  const g = new IcosahedronGeometry(1, detail);
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  const m = mergeVertices(g, 1e-4);
  return { pos: [...(m.attributes.position!.array as Float32Array)], idx: [...m.index!.array] };
};
const BALL1 = unitBall(1), BALL2 = unitBall(2);

const GRID = 20, QUAD = CELL / GRID;

function ground(sheet: Sheet, cx: number, cz: number): Float32Array {
  const W = GRID + 3, h = new Float32Array(W * W), ox = cx * CELL, oz = cz * CELL;
  for (let i = 0; i < W; i++) for (let j = 0; j < W; j++) h[i * W + j] = floorAt(ox + (i - 1) * QUAD, oz + (j - 1) * QUAD);
  const normals = new Float32Array((GRID + 1) ** 2 * 3);
  for (let i = 0; i <= GRID; i++) for (let j = 0; j <= GRID; j++) {
    const at = (a: number, b: number) => h[(i + 1 + a) * W + j + 1 + b]!;
    const y = at(0, 0), nx = (at(-1, 0) - at(1, 0)) / (2 * QUAD), nz = (at(0, -1) - at(0, 1)) / (2 * QUAD), l = Math.hypot(nx, 1, nz);
    normals.set([nx / l, 1 / l, nz / l], (i * (GRID + 1) + j) * 3);
    const x = ox + i * QUAD, z = oz + j * QUAD;
    // Neighbours higher than this point shade it.
    const pit = clamp((at(-1, 0) + at(1, 0) + at(0, -1) + at(0, 1) - 4 * y) * 0.16, -0.2, 0.35);
    let c = mix(SAND, SAND2, 0.5 + 0.5 * noise3(x / 5, 0, z / 5, 7));
    c = mix(c, SILT, smooth(24, 52, -y));
    c = mix(c, ABYSS, smooth(55, 85, -y));
    c = mix(c, -y < 45 ? STONE[1]! : DEEP_STONE[0]!, smooth(0.55, 1.1, Math.hypot(nx, nz)) * 0.8);
    c = mix(c, GRASS, kelpAt(x, z) > 0 ? 0.35 : 0);
    sheet.vertex([i * QUAD, y, j * QUAD], dim(c, 1 - pit));
    if (i < GRID && j < GRID) {
      const a = i * (GRID + 1) + j, b = a + GRID + 1;
      sheet.idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  return normals;
}

function rock(sheet: Sheet, k: Rock, ox: number, oz: number): void {
  const deep = smooth(28, 62, -k.y), pick = k.seed % 3;
  const base = mix(STONE[pick]!, DEEP_STONE[k.seed % 2]!, deep);
  const s = k.seed * 0.37;
  sheet.ball([k.x - ox, k.y, k.z - oz], [k.rx, k.ry, k.rz], Math.max(k.rx, k.ry, k.rz) > 1.7, (p) => {
    const n = noise3(p[0] * 1.7 + s, p[1] * 1.7, p[2] * 1.7 - s, 5) * 0.7 + noise3(p[0] * 4 + s, p[1] * 4, p[2] * 4, 6) * 0.3;
    let c = mix(base, dim(base, 0.62), 0.5 - 0.5 * n);
    c = mix(c, MOSS, smooth(0.35, 0.85, p[1] + n * 0.35) * (1 - deep) * 0.75);
    c = dim(c, 0.7 + 0.3 * smooth(-0.8, 0.5, p[1]));
    // Dents only go inwards, so the camera that keeps clear of the smooth shape never cuts the stone.
    return { c, at: 0.9 + 0.1 * clamp(n * 1.6, -1, 1) };
  }, 0, k.yaw);
}

function coral(sheet: Sheet, r: Rng, x: number, y: number, z: number): void {
  const c = r.pick(CORAL), light = mix(c, [1, 1, 1], 0.45), size = r.range(0.7, 1.5);
  switch (r.int(0, 3)) {
    case 0:
      for (let i = r.int(3, 6); i > 0; i--) {
        const h = size * r.range(0.6, 1.5), a = r.range(0, 6.28), d = r.range(0.1, 0.45) * size;
        const bx = x + Math.cos(a) * d, bz = z + Math.sin(a) * d, tip: P3 = [bx + Math.cos(a) * h * 0.2, y + h, bz + Math.sin(a) * h * 0.2];
        sheet.tube([bx, y - 0.2, bz], tip, 0.13 * size, 0.2 * size, 7, dim(c, 0.6), light, 0, false);
        sheet.tube(tip, [tip[0], tip[1] - 0.25, tip[2]], 0.2 * size, 0.12 * size, 7, light, dim(c, 0.2), 0, false, true);
      }
      break;
    case 1: {
      const grow = (from: P3, a: number, tilt: number, len: number, w: number, depth: number): void => {
        const to: P3 = [from[0] + Math.cos(a) * Math.sin(tilt) * len, from[1] + Math.cos(tilt) * len, from[2] + Math.sin(a) * Math.sin(tilt) * len];
        sheet.tube(from, to, w, w * 0.72, 5, depth === 3 ? dim(c, 0.6) : c, depth === 1 ? light : c);
        if (depth > 1) for (let i = 0; i < 2; i++) grow(to, a + r.range(-0.5, 0.5) + i * Math.PI, tilt * 0.4 + r.range(0.3, 0.6), len * 0.75, w * 0.7, depth - 1);
      };
      for (let i = 0; i < 2; i++) grow([x, y - 0.15, z], r.range(0, 6.28), r.range(0.1, 0.4), size * 0.65, size * 0.13, 3);
      break;
    }
    case 2:
      sheet.ball([x, y + size * 0.15, z], [size * 0.62, size * 0.5, size * 0.62], true, (p) => {
        const g = Math.sin(p[0] * 9 + 2 * Math.sin(p[2] * 6)) * Math.sin(p[2] * 8 + p[1] * 5);
        return { c: mix(dim(c, 0.55), light, 0.5 + 0.5 * g), at: 0.95 + 0.05 * g };
      });
      break;
    default:
      for (let i = 0; i < r.int(1, 3); i++) {
        const h = size * (0.45 + i * 0.45), w = size * r.range(0.6, 0.95), dx = r.range(-0.3, 0.3), dz = r.range(-0.3, 0.3);
        sheet.tube([x, y - 0.1, z], [x + dx, y + h, z + dz], 0.12 * size, 0.2 * size, 6, dim(c, 0.55), c, 0, false);
        sheet.ball([x + dx, y + h, z + dz], [w, 0.1 * size, w], false, (p) => ({ c: mix(c, light, smooth(0.6, 1, Math.hypot(p[0], p[2]))) }));
      }
  }
}

/** Glowing plants of the dark layer. */
function lamp(sheet: Sheet, r: Rng, x: number, y: number, z: number): void {
  const c = r.pick(SHINE);
  for (let i = r.int(2, 5); i > 0; i--) {
    const a = r.range(0, 6.28), h = r.range(0.5, 1.9), d = r.range(0.1, 0.5);
    const top: P3 = [x + Math.cos(a) * d * 1.7, y + h, z + Math.sin(a) * d * 1.7], q = r.range(0.09, 0.2);
    sheet.tube([x + Math.cos(a) * d * 0.5, y - 0.1, z + Math.sin(a) * d * 0.5], top, 0.05, 0.03, 4, dim(c, 0.25), c, 0.25, false);
    sheet.ball(top, [q, q * 1.2, q], false, () => ({ c }), 1);
  }
}

function blade(sheet: Sheet, x: number, y: number, z: number, a: number, h: number, w: number, lean: number, c0: Rgb, c1: Rgb): void {
  const s = sheet.size, cx = Math.cos(a) * w, cz = Math.sin(a) * w, lx = -Math.sin(a) * lean, lz = Math.cos(a) * lean;
  for (let i = 0; i < 3; i++) {
    const u = i / 3, k = 1 - u * 0.55, q = u * u;
    for (const d of [-1, 1]) sheet.vertex([x + cx * k * d + lx * q, y + h * u - 0.1, z + cz * k * d + lz * q], mix(c0, c1, u), h * u);
  }
  sheet.vertex([x + lx, y + h, z + lz], c1, h);
  for (let i = 0; i < 2; i++) sheet.idx.push(s + i * 2, s + i * 2 + 1, s + i * 2 + 2, s + i * 2 + 1, s + i * 2 + 3, s + i * 2 + 2);
  sheet.idx.push(s + 4, s + 5, s + 6);
}

function stalk(sheet: Sheet, r: Rng, x: number, y: number, z: number, h: number): void {
  const n = 8, w = 0.055, turn = r.range(0, 6.28);
  for (const a of [turn, turn + Math.PI / 2]) {
    const s = sheet.size;
    for (let i = 0; i <= n; i++) {
      const u = i / n, k = w * (1 - 0.6 * u), px = x + 0.35 * Math.sin(u * 7 + turn), pz = z + 0.35 * Math.cos(u * 6 + turn);
      for (const d of [-1, 1]) sheet.vertex([px + Math.cos(a) * k * d, y - 0.2 + h * u, pz + Math.sin(a) * k * d], mix(dim(KELP, 0.6), KELP, u), h * u);
      if (i < n) sheet.idx.push(s + i * 2, s + i * 2 + 1, s + i * 2 + 2, s + i * 2 + 1, s + i * 2 + 3, s + i * 2 + 2);
    }
  }
  for (let q = r.range(0.8, 1.6), a = turn; q < h; q += r.range(0.7, 1.1), a += 2.4) {
    const u = q / h, px = x + 0.35 * Math.sin(u * 7 + turn), pz = z + 0.35 * Math.cos(u * 6 + turn), l = r.range(0.8, 1.4), t = r.range(0.13, 0.22);
    const s = sheet.size, c = mix(KELP, KELP2, r.range(0.2, 0.9)), dx = Math.cos(a), dz = Math.sin(a);
    sheet.vertex([px, y + q, pz], c, q);
    sheet.vertex([px + dx * l * 0.45 - dz * t, y + q + 0.28 * l, pz + dz * l * 0.45 + dx * t], c, q);
    sheet.vertex([px + dx * l * 0.45 + dz * t, y + q + 0.2 * l, pz + dz * l * 0.45 - dx * t], dim(c, 0.8), q);
    sheet.vertex([px + dx * l, y + q + 0.12 * l, pz + dz * l], mix(c, KELP2, 0.5), q);
    sheet.idx.push(s, s + 1, s + 2, s + 1, s + 3, s + 2);
  }
}

function build(cx: number, cz: number): { hard: BufferGeometry; soft: BufferGeometry | null } {
  const hard = new Sheet(), soft = new Sheet(), ox = cx * CELL, oz = cz * CELL;
  const r = new Rng(Math.floor(hash3(cx, 11, cz, 23) * 2 ** 31));
  const normals = ground(hard, cx, cz);
  const rocks = rocksOf(cx, cz);
  for (const k of rocks) rock(hard, k, ox, oz);

  const free = (x: number, z: number) => Math.hypot(ox + x - OCEAN.nest.x, oz + z - OCEAN.nest.z) > 6
    && rocks.every((k) => Math.hypot(ox + x - k.x, oz + z - k.z) > Math.max(k.rx, k.rz) * 0.8);
  // Corals like company.
  for (let i = 0; i < 7; i++) {
    const gx = r.range(1, CELL - 1), gz = r.range(1, CELL - 1);
    for (let n = r.int(2, 5); n > 0; n--) {
      const x = clamp(gx + r.range(-2.6, 2.6), 0, CELL), z = clamp(gz + r.range(-2.6, 2.6), 0, CELL), y = floorAt(ox + x, oz + z);
      if (y > -2 || !free(x, z)) continue;
      if (-y < 40 && r.chance(smooth(46, 26, -y) * 0.95)) coral(hard, r, x, y, z);
      else if (-y > 42 && r.chance(0.55)) lamp(hard, r, x, y, z);
    }
  }
  for (let i = 0; i < 34; i++) {
    const gx = r.range(0, CELL), gz = r.range(0, CELL);
    const y0 = floorAt(ox + gx, oz + gz);
    if (y0 > -1 || -y0 > 58 || !free(gx, gz)) continue;
    const far = smooth(20, 55, -y0), c0 = mix(dim(GRASS, 0.5), SILT, far * 0.5), c1 = mix(GRASS2, SILT, far * 0.5);
    for (let n = r.int(4, 8); n > 0; n--) {
      const x = gx + r.range(-0.6, 0.6), z = gz + r.range(-0.6, 0.6);
      blade(soft, x, floorAt(ox + x, oz + z), z, r.range(0, 6.28), r.range(0.5, 1.7), r.range(0.05, 0.1), r.range(-0.4, 0.4), c0, c1);
    }
  }
  for (let x = 1.5; x < CELL; x += 3) for (let z = 1.5; z < CELL; z += 3) {
    const px = x + r.range(-1.3, 1.3), pz = z + r.range(-1.3, 1.3), k = kelpAt(ox + px, oz + pz);
    if (k <= 0 || !r.chance(0.12 + k * 0.5)) continue;
    const y = floorAt(ox + px, oz + pz);
    stalk(soft, r, px, y, pz, Math.min(-y - 0.5, kelpHeight(y) * r.range(0.75, 1.1)));
  }

  const g = hard.geometry('aShine');
  // The ground keeps exact normals, so cells join without seams.
  (g.attributes.normal!.array as Float32Array).set(normals);
  return { hard: g, soft: soft.size ? soft.geometry('aBend') : null };
}

const REACH = 2;

/** Cells of the sea bed around the camera. Appear one per frame, far ones are freed. */
export class Chunks {
  private readonly hard: Material = groundMaterial();
  private readonly soft: Material = softMaterial();
  private readonly live = new Map<string, Group>();

  constructor(private readonly scene: Scene) {}

  /** `budget` is the number of cells that can be built now. */
  update(x: number, z: number, budget = 1, sight = 99): void {
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    const want: { i: number; j: number; d: number }[] = [];
    for (let i = cx - REACH; i <= cx + REACH; i++) for (let j = cz - REACH; j <= cz + REACH; j++) {
      if (!this.live.has(`${i},${j}`)) want.push({ i, j, d: Math.hypot((i + 0.5) * CELL - x, (j + 0.5) * CELL - z) });
    }
    want.sort((a, b) => a.d - b.d);
    for (const { i, j } of want.slice(0, budget)) {
      const { hard, soft } = build(i, j), g = new Group();
      const m = new Mesh(hard, this.hard);
      m.receiveShadow = true;
      g.add(m);
      if (soft) g.add(new Mesh(soft, this.soft));
      g.position.set(i * CELL, 0, j * CELL);
      this.live.set(`${i},${j}`, g);
      this.scene.add(g);
    }
    for (const [key, g] of this.live) {
      // Cells hidden in the haze are not drawn at all.
      const nx = clamp(x, g.position.x, g.position.x + CELL) - x, nz = clamp(z, g.position.z, g.position.z + CELL) - z;
      g.visible = Math.hypot(nx, nz) < sight;
      const [i, j] = key.split(',').map(Number) as [number, number];
      if (Math.max(Math.abs(i - cx), Math.abs(j - cz)) > REACH + 1) this.drop(key, g);
    }
  }

  private drop(key: string, g: Group): void {
    for (const m of g.children) (m as Mesh).geometry.dispose();
    this.scene.remove(g);
    this.live.delete(key);
  }

  dispose(): void {
    for (const [k, g] of this.live) this.drop(k, g);
    this.hard.dispose();
    this.soft.dispose();
  }
}
