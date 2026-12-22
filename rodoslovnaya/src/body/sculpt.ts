import { MESH } from '../config/body';
import { PART_RULES } from '../config/parts';
import { clamp, lerp, smooth } from '../core/math';
import { noise3, Rng } from '../core/rng';
import { finPairs, isPaired } from '../genome/genome';
import type { Form, Genome, PartGene } from '../genome/types';
import { add, Clay, cross, dot, scale, turn, unit, type Bind, type Paint, type Painter, type Rgb, type Station } from './clay';
import { BodyShape, type V3 } from './shape';
import { boneT, planStance, type Stance } from './stance';

/** Fixed bone layout, the same for every creature. All bones are independent, in creature space. */
export const BONES = {
  spine: 0,
  tail: MESH.spineBones,
  limb: MESH.spineBones + MESH.tailBones,
  /** Eyeball, pupil, upper and lower lid of up to four eyes. */
  eye: MESH.spineBones + MESH.tailBones + 18,
  /** Lips and two side jaws. */
  mouth: MESH.spineBones + MESH.tailBones + 18 + 16,
  count: MESH.spineBones + MESH.tailBones + 18 + 16 + 3,
} as const;
export const eyeBone = (index: number, joint: number): number => BONES.eye + index * 4 + joint;
export const limbBone = (pair: number, side: 1 | -1, joint: number): number =>
  BONES.limb + (pair * 2 + (side === 1 ? 0 : 1)) * 3 + joint;

export interface FinPlan {
  pair: number;
  side: 1 | -1;
  t: number;
  root: V3;
  tip: V3;
}

export interface EyePlan {
  index: number;
  side: 1 | -1;
  t: number;
  r: number;
  c: V3;
  /** Line of sight, sideways and up axes at rest. */
  look: V3;
  x: V3;
  y: V3;
}

export interface MouthPlan {
  t: number;
  p: V3;
  /** Axis around which the side jaws open. */
  up: V3;
  sign: number;
  jaws: V3[];
}

/** Everything needed to draw and move one creature, without any graphics library. */
export interface BodyData {
  form: Form;
  shape: BodyShape;
  position: Float32Array;
  color: Float32Array;
  /** Emitted colour of every vertex. */
  glow: Float32Array;
  skinIndex: Uint16Array;
  skinWeight: Float32Array;
  index: Uint32Array;
  /** Rest position of every bone. */
  rest: V3[];
  stance: Stance;
  fins: FinPlan[];
  eyes: EyePlan[];
  mouth: MouthPlan | null;
  hasTail: boolean;
  /** Centre and radius of every part, for picking and labels. */
  anchors: Map<number, { p: V3; r: number; t: number; side: V3 }[]>;
  triangles: number;
}

export interface SculptOptions {
  form: Form;
  detail: 'near' | 'far';
  /** Only draw this part, for icons. */
  only?: number;
}

const srgb = (hex: number): Rgb => {
  const f = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return [f(((hex >> 16) & 255) / 255), f(((hex >> 8) & 255) / 255), f((hex & 255) / 255)];
};
/** Livelier than plain clay: colours are pushed away from grey. */
const vivid = (hex: number): Rgb => {
  const c = srgb(hex), l = 0.3 * c[0] + 0.55 * c[1] + 0.15 * c[2];
  return [clamp(l + (c[0] - l) * 1.35, 0.01, 1), clamp(l + (c[1] - l) * 1.35, 0.01, 1), clamp(l + (c[2] - l) * 1.35, 0.01, 1)];
};
const mix = (a: Rgb, b: Rgb, k: number): Rgb => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
const shade = (a: Rgb, k: number): Rgb => [clamp(a[0] * k, 0, 1), clamp(a[1] * k, 0, 1), clamp(a[2] * k, 0, 1)];

const BONE_CLAY = srgb(0xf0e2c4);
const EYE_WHITE = srgb(0xf6eeda);
const DARK = srgb(0x2a2024);
const FLESH = srgb(0xb4524a);
const INK = srgb(0x2c2a45);
const MINT = srgb(0xa9e6cf);
const SPARK = srgb(0xffe45c);
const VENOM = srgb(0x9bd42e);
const BRUISE = srgb(0x6b3a7c);

/** Builds the finest mesh that still fits the triangle budget. */
export function sculpt(g: Genome, opt: SculptOptions): BodyData {
  const limit = opt.detail === 'near' ? MESH.nearTriangles : MESH.farTriangles;
  for (let q = 1; ; q -= 0.2) {
    const body = sculptAt(g, opt, q);
    if (body.triangles <= limit || q <= 0.21) return body;
  }
}

/** Small parts nobody can see from afar. */
const MINOR: ReadonlySet<PartGene['kind']> = new Set(['gills', 'whiskers', 'simpleMouth', 'herbivoreMouth', 'inkSac', 'sucker', 'jet', 'poison', 'electro']);

function sculptAt(g: Genome, opt: SculptOptions, quality: number): BodyData {
  const shape = new BodyShape(g);
  const stance = planStance(g, shape);
  const clay = new Clay();
  const near = opt.detail === 'near';
  const land = opt.form === 'land';
  /** Picks a segment count for the current level of detail. */
  const n = (fine: number, rough: number) => (near ? Math.round(lerp(rough, fine, quality)) : rough);

  const base = vivid(g.skin.base), accent = vivid(g.skin.accent), glowRgb = srgb(g.skin.glow);
  const gp = g.skin.glowPower;
  const has = (k: PartGene['kind']) => g.parts.find((p) => p.kind === k);
  const show = (p: PartGene | undefined) => opt.only === undefined || p?.uid === opt.only;
  const anchors: BodyData['anchors'] = new Map();

  const rest: V3[] = [];
  for (let i = 0; i < MESH.spineBones; i++) {
    const p = shape.axis(boneT(i));
    rest.push([0, p.y, p.z]);
  }
  const bindAt = (t: number): Bind => {
    const f = clamp(t, 0, 1) * (MESH.spineBones - 1), i = Math.min(MESH.spineBones - 2, Math.floor(f));
    return [i, i + 1, f - i];
  };

  // ---- Skin -------------------------------------------------------------------------------------
  const chameleon = has('chameleon');
  const light = has('lightPattern');
  const muscle = has('strongTail');
  const swell = (t: number) => (muscle
    ? 0.055 * muscleSize(muscle) * smooth(0.55, 0.72, t) * (1 - smooth(0.9, 1, t)) * (1 + 0.5 * Math.cos(t * 95))
    : 0);

  const skinPaint = (t: number, a: number, p: V3): Paint => {
    const thumb = noise3(p[0] * 2.2, p[1] * 2.2, p[2] * 2.2, g.seed + 11);
    let c = shade(base, 1 + 0.13 * thumb);
    let k = 0;
    const wob = 0.5 * noise3(p[0] * 3, p[1] * 3, p[2] * 3, g.seed + 3);
    const under = smooth(0.58, 0.74, a / Math.PI + wob * 0.12);
    let glow = 0;
    switch (g.skin.pattern) {
      case 'plain': break;
      case 'belly': k = under; break;
      case 'stripes': {
        const s = Math.sin(t * shape.length * 11 + wob * 2.4 + Math.cos(a) * 0.9);
        k = smooth(0.15, 0.55, s) * (1 - under * 0.8);
        glow = smooth(0.75, 1, s) * (1 - under);
        break;
      }
      case 'spots': {
        const s = noise3(Math.abs(p[0]) * 5.2 + 9, p[1] * 5.2, p[2] * 5.2, g.seed + 21);
        k = smooth(0.12, 0.32, s) * (1 - under * 0.6);
        glow = smooth(0.4, 0.7, s) * (1 - under);
        break;
      }
      case 'rings': {
        const s = Math.cos(t * Math.PI * 2 * 5);
        k = smooth(0.35, 0.7, s);
        glow = smooth(0.85, 1, s);
        break;
      }
    }
    // A faint line of light runs along the flank of every creature.
    const flank = Math.exp(-(((a / Math.PI - 0.47) / 0.035) ** 2)) * smooth(0.18, 0.3, t) * (1 - smooth(0.85, 0.97, t));
    glow = Math.max(glow * 0.75, flank * 0.8);
    c = mix(c, shade(accent, 1 + 0.1 * thumb), k * 0.92);
    if (chameleon) {
      const cell = noise3(Math.abs(p[0]) * 6, p[1] * 6, p[2] * 6, g.seed + 40);
      const cell2 = noise3(Math.abs(p[0]) * 9 + 4, p[1] * 9, p[2] * 9, g.seed + 41);
      c = mix(c, mix([c[1], c[0], c[2]], srgb(0x5fb0a0), 0.45), smooth(-0.05, 0.1, cell) * 0.75);
      c = mix(c, srgb(0xe8d27a), smooth(0.3, 0.42, cell2) * 0.6);
    }
    if (muscle) c = mix(c, shade(accent, 0.8), smooth(0.02, 0.06, swell(t)) * 0.7);
    if (light) glow = Math.max(glow, flank);
    return { c: mix(c, glowRgb, Math.max(0, glow - flank * 0.7) * gp * 0.4), g: glow * gp };
  };

  if (opt.only === undefined) {
    const nt = n(42, 12), na = n(22, 8);
    const ts = Array.from({ length: nt + 1 }, (_, i) => {
      const u = i / nt;
      return lerp(u, 0.5 - 0.5 * Math.cos(u * Math.PI), 0.65);
    });
    const rows = ts.map((t) => Array.from({ length: na }, (_, j) => shape.point(t, (j / na) * Math.PI * 2, swell(t))));
    clay.sheet(rows, (i) => { const c = shape.axis(ts[i]!); return [0, c.y, c.z]; }, (u, v, p) => {
      const a = v * Math.PI * 2;
      return skinPaint(ts[Math.round(u * nt)]!, a > Math.PI ? Math.PI * 2 - a : a, p);
    }, (u) => bindAt(ts[Math.round(u * nt)]!));
  }

  // ---- Parts ------------------------------------------------------------------------------------
  interface Frame { o: V3; n: V3; f: V3; s: V3; bind: Bind; r: number; t: number }
  let mouth: MouthPlan | null = null;
  /** Local axes of a place on the skin: n outwards, f to the nose, s sideways. */
  const frame = (p: PartGene, t = p.t, a = p.a): Frame => {
    const ax = shape.axis(t);
    const nn = shape.normal(t, a);
    let f = unit(add([0, -ax.ty, -ax.tz], nn, ax.ty * nn[1] + ax.tz * nn[2]));
    if (Math.abs(dot(f, nn)) > 0.5) f = [0, 1, 0];
    f = turn(f, nn, p.tilt);
    return { o: shape.point(t, a), n: nn, f, s: cross(nn, f), bind: bindAt(t), r: (ax.h + ax.w) / 2, t };
  };
  const lvl = (p: PartGene) => p.size * (1 + 0.12 * (p.level - 1));
  const anchor = (p: PartGene, at: V3, r: number, t = p.t) => {
    const list = anchors.get(p.uid) ?? [];
    const c = shape.axis(t);
    const push = (q: V3) => list.push({ p: q, r: Math.max(0.06, r), t, side: unit([q[0], q[1] - c.y, q[2] - c.z]) });
    push(at);
    if (isPaired(p)) push([-at[0], at[1], at[2]]);
    anchors.set(p.uid, list);
  };
  /** Runs once, or twice with mirroring for paired parts. */
  const both = (p: PartGene, make: () => void) => {
    make();
    if (isPaired(p)) {
      clay.mirror = true;
      make();
      clay.mirror = false;
    }
  };
  const flat = (c: Rgb, glow = 0): Paint => ({ c, g: glow });
  const cone = (f: Frame, from: V3, dir: V3, bend: V3, len: number, r: number, paint: Painter) => {
    const k = n(4, 1);
    const pts: V3[] = [], rs: number[] = [];
    for (let i = 0; i <= k; i++) {
      const u = i / k;
      pts.push(add(add(from, dir, len * u), bend, len * u * u));
      rs.push(Math.max(0.001, r * (1 - u ** 1.4)));
    }
    clay.tube(pts, rs, n(7, 3), paint, f.bind);
  };
  const boneFade = (tip: Rgb = BONE_CLAY): Painter => (u) => ({ c: mix(shade(tip, 0.72), tip, smooth(0, 0.6, u)), g: 0 });

  /** Flat clay leaf with rays: fins, sails and tail lobes. */
  const leaf = (
    root: V3, out: V3, chord: V3, len: number, width: number, thick: number,
    outline: (u: number) => [number, number], paint: Painter, bind: Bind | ((u: number) => Bind),
  ) => {
    const k = n(8, 3), sides = n(13, 4);
    const nn = unit(cross(out, chord));
    const rows: V3[][] = [], mids: V3[] = [];
    for (let i = 0; i <= k; i++) {
      const u = i / k;
      const [mid, wide] = outline(u);
      const half = Math.max(0.01, wide * Math.sqrt(1 - u ** 7));
      const c = add(add(root, out, len * u), chord, width * mid);
      mids.push(c);
      rows.push(Array.from({ length: sides }, (_, j): V3 => {
        const a = (j / sides) * Math.PI * 2;
        const x = Math.cos(a);
        const ray = near ? 1 + 0.45 * Math.cos(x * 9) * u : 1;
        const edge = near ? 1 + 0.05 * Math.cos(x * 9) * smooth(0.5, 1, u) : 1;
        return add(add(c, chord, width * half * x * edge), nn, Math.sin(a) * thick * (1 - 0.65 * u) * ray);
      }));
    }
    clay.sheet(rows, (i) => mids[i]!, paint, bind);
  };

  /** Fin spread like a fan: rays run from the root and the edge is scalloped between them. */
  const fan = (
    root: V3, out: V3, chord: V3, len: number, width: number, thick: number, rays: number,
    reach: (x: number) => number, bind: Bind | ((u: number) => Bind),
  ) => {
    const k = n(5, 2), half = near ? Math.max(4, Math.round(rays * 2 * (0.4 + 0.6 * quality))) : 2, sides = half * 2;
    const nn = unit(cross(out, chord));
    const rows: V3[][] = [], mids: V3[] = [];
    const across = (j: number) => (j <= half ? 1 - (2 * j) / half : -1 + (2 * (j - half)) / half);
    for (let i = 0; i <= k; i++) {
      const u = i / k, spread = lerp(0.26, 1, u ** 0.85);
      mids.push(add(root, out, len * u * 0.9));
      rows.push(Array.from({ length: sides }, (_, j): V3 => {
        const x = across(j), front = j > 0 && j < half ? 1 : j > half ? -1 : 0;
        const ray = Math.cos(x * Math.PI * rays);
        const l = len * u * reach(x) * (near ? 1 + 0.075 * ray * smooth(0.4, 1, u) : 1);
        const w = width * x * spread;
        return add(add(add(root, out, l), chord, w), nn, front * thick * (1 - 0.88 * u) * (near ? 0.75 + 0.45 * ray : 1));
      }));
    }
    clay.sheet(rows, (i) => mids[i]!, (u, v) => {
      const x = across(Math.round(v * sides));
      const ray = near ? 0.5 + 0.5 * Math.cos(x * Math.PI * rays) : 0.5;
      const c = mix(mix(base, accent, smooth(0.05, 0.55, u)), mix(accent, glowRgb, 0.55), smooth(0.72, 1, u) * 0.8);
      return { c: shade(c, 0.78 + 0.32 * ray), g: smooth(0.55, 1, u) * gp * (0.25 + 0.6 * ray) };
    }, bind);
  };

  // ---- Eyes: white, iris, pupil and two lids, each on its own bone ----------------------------------
  const eyes: EyePlan[] = [];
  for (let i = BONES.eye; i < BONES.count; i++) rest[i] = [0, 0, 0];
  const drawEye = (p: PartGene, r: number, visible: boolean): V3 => {
    const f = frame(p);
    const look = unit(add(add(f.n, f.f, 0.62), [0, 0.02, 0]));
    const c = add(f.o, f.n, r * 0.4);
    const ex = unit(cross(look, [0, 1, 0.01])), ey = cross(ex, look);
    const fit = (v: V3, s: number): V3 => [v[0] * s, v[1], v[2]];
    for (const side of isPaired(p) ? ([1, -1] as const) : ([1] as const)) {
      if (eyes.length >= 4) break;
      const e: EyePlan = { index: eyes.length, side, t: p.t, r, c: fit(c, side), look: fit(look, side), x: ex, y: ey };
      e.x = unit(cross(e.look, [0, 1, 0.01]));
      e.y = cross(e.x, e.look);
      eyes.push(e);
      const b = (j: number): Bind => [eyeBone(e.index, j), eyeBone(e.index, j), 0];
      for (const j of [0, 2, 3]) rest[eyeBone(e.index, j)] = e.c;
      rest[eyeBone(e.index, 1)] = add(e.c, e.look, r * 0.98);
      if (!visible) continue;
      const disc = (out: number, w: number, h: number, depth: number, rows: number, sides: number, paint: Paint, bone: number, dx = 0, dy = 0) =>
        clay.blob(add(add(add(e.c, e.look, r * out), e.x, r * dx), e.y, r * dy), scale(e.x, r * w), scale(e.y, r * h), scale(e.look, r * depth), rows, sides, paint, b(bone));
      disc(0, 1, 1, 1, n(8, 2), n(13, 5), flat(EYE_WHITE), 0);
      if (near) disc(0.72, 0.76, 0.76, 0.2, 4, 13, flat(mix(glowRgb, srgb(0xffb020), 0.4), 0.3 * gp), 0);
      disc(0.9, 0.6, 0.66, near ? 0.2 : 0.3, n(4, 2), n(12, 4), flat(DARK), 1);
      if (near) {
        disc(1.08, 0.15, 0.17, 0.07, 3, 7, flat(EYE_WHITE, 0.4), 1, -0.16 * side, 0.2);
        disc(1.07, 0.07, 0.07, 0.05, 3, 5, flat(EYE_WHITE, 0.3), 1, 0.16 * side, -0.18);
      }
      // Lids are half-shells; their edge stands 50 degrees above and below the line of sight.
      for (const [joint, dir, color] of [[2, 1, shade(base, 0.82)], [3, -1, shade(base, 0.95)]] as const) {
        if (!near && (joint === 3 || quality < 0.7)) continue;
        const pole = turn(e.look, e.x, dir * (140 * Math.PI) / 180);
        const py = cross(e.x, pole), m = n(5, 2), R = r * (joint === 2 ? 1.17 : 1.14);
        clay.loft(Array.from({ length: m + 1 }, (_, i): Station => {
          const q = (i / m) * 1.56, w = R * Math.max(0.001, Math.sin(q));
          return { c: add(e.c, pole, R * Math.cos(q)), x: scale(e.x, w), y: scale(py, w) };
        }), n(14, 5), (u) => ({ c: mix(color, shade(accent, 0.8), smooth(0.86, 1, u) * 0.7), g: 0 }), b(joint));
      }
    }
    return c;
  };

  if (opt.only === undefined && !has('bigEyes')) {
    // Every creature sees at least a little.
    // Round cells are seen from above, so their eyes are bigger and closer to the top.
    const young = 1 - smooth(1, 1.45, g.spine[0]!.z - g.spine[g.spine.length - 1]!.z);
    const p: PartGene = { uid: -1, kind: 'bigEyes', level: 1, t: 0.13 + 0.07 * young, a: 1.05 - 0.3 * young, size: 1, tilt: 0, width: 1 };
    drawEye(p, 0.035 + (0.19 + 0.13 * young) * frame(p).r, true);
  }

  const pairs = finPairs(g).slice(0, 3);
  const fins: FinPlan[] = [];
  const setLimbRest = (pair: number, joint: number, p: V3) => {
    rest[limbBone(pair, 1, joint)] = p;
    rest[limbBone(pair, -1, joint)] = [-p[0], p[1], p[2]];
  };
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) setLimbRest(i, j, [0, 0, 0]);

  // Tail bones continue the spine.
  const end = shape.axis(1);
  const tailPart = has('tailFin') ?? has('flagellum');
  const tailLen = tailPart
    ? lvl(tailPart) * (tailPart.kind === 'flagellum' ? 1.15 : land ? 0.75 : 0.6) * (0.6 + shape.length * 0.2)
    : 0.1;
  const back: V3 = [0, end.ty, end.tz];
  const tip = shape.point(1, 0);
  for (let i = 0; i < MESH.tailBones; i++) rest[BONES.tail + i] = add(tip, back, (tailLen * i) / MESH.tailBones);
  const tailBind = (u: number): Bind => {
    const f = clamp(u, 0, 1) * MESH.tailBones - 0.5;
    if (f <= 0) return [MESH.spineBones - 1, BONES.tail, clamp(f + 1, 0, 1)];
    const i = Math.min(MESH.tailBones - 2, Math.floor(f));
    return [BONES.tail + i, BONES.tail + i + 1, clamp(f - i, 0, 1)];
  };

  const drawLeg = (p: PartGene, pair: number) => {
    const L = stance.legs.find((l) => l.pair === pair && l.side === 1)!;
    const hip = L.hip;
    setLimbRest(pair, 0, hip);
    setLimbRest(pair, 1, [hip[0], hip[1] - L.thigh, hip[2]]);
    setLimbRest(pair, 2, [hip[0], hip[1] - L.thigh - L.shin, hip[2]]);
    if (!show(p)) return;
    const th = L.thickness, total = L.thigh + L.shin;
    both(p, () => {
      const side = clay.mirror ? -1 : 1;
      const b = (j: number) => limbBone(pair, side as 1 | -1, j);
      const profile = near
        ? [[-0.07, 0.5], [0, 1.25], [0.12, 1.5], [0.27, 1.3], [0.41, 0.98], [0.5, 0.95], [0.59, 0.92], [0.72, 0.88], [0.88, 0.72], [1, 0.78]]
        : [[-0.05, 0.8], [0.14, 1.45], [0.5, 0.95], [1, 0.78]];
      const st = profile.map(([u, k]): Station => ({
        c: [hip[0], hip[1] - total * u!, hip[2]], x: [th * k!, 0, 0], y: [0, 0, th * k!],
      }));
      clay.loft(st, n(9, 4), (u) => {
        const q = profile[Math.round(u * (profile.length - 1))]![0]!;
        return { c: mix(shade(base, 0.95), shade(accent, 0.85), smooth(0.45, 0.9, q)), g: Math.exp(-(((q - 0.5) / 0.05) ** 2)) * gp * 0.4 };
      }, (u) => {
        const q = profile[Math.round(u * (profile.length - 1))]![0]!;
        return [b(0), b(1), smooth(0.38, 0.62, q)];
      });
      // Wide fins become broad webbed feet, narrow ones become small hooves.
      const foot: V3 = [hip[0], hip[1] - total, hip[2]];
      const w = th * (0.75 + 0.75 * p.width), len = th * (1.35 + 0.3 * p.width);
      const sole = add(foot, [0, -L.ankle * 0.35, len * 0.35]);
      const bind: Bind = [b(2), b(2), 0];
      clay.blob(sole, [w, 0, 0], [0, L.ankle * 0.65, 0], [0, 0, len], n(5, 2), n(9, 4), flat(shade(accent, 0.85)), bind);
      if (near) {
        const toes = p.width > 0.8 ? 3 : 2;
        for (let i = 0; i < toes; i++) {
          const x = (i / (toes - 1) - 0.5) * 2;
          const c = add(sole, [x * w * 0.68, -L.ankle * 0.12, len * (0.88 - 0.18 * Math.abs(x))]);
          const q = L.ankle * 0.52;
          clay.blob(c, [q * 0.95, 0, 0], [0, q, 0], [x * q * 0.4, 0, q * 1.35], n(5, 3), n(7, 5), flat(BONE_CLAY), bind);
        }
      }
    });
    anchor(p, add(hip, [0, -total * 0.45, 0]), total * 0.35);
  };

  const drawFin = (p: PartGene, pair: number) => {
    const f = frame(p);
    const len = lvl(p) * (0.32 + 0.42 * f.r + shape.length * 0.045), width = len * 0.5 * p.width;
    const out = unit(add(add(f.n, f.f, -0.62), [0, -0.12, 0]));
    const chord = unit(add(f.f, out, -dot(f.f, out)));
    const root = add(f.o, f.n, -0.35 * Math.min(width, f.r));
    const mid = add(root, out, len * 0.55);
    setLimbRest(pair, 0, root);
    setLimbRest(pair, 1, mid);
    setLimbRest(pair, 2, add(root, out, len));
    for (const side of [1, -1] as const) {
      fins.push({ pair, side, t: p.t, root: [root[0] * side, root[1], root[2]], tip: [mid[0] * side, mid[1], mid[2]] });
    }
    if (!show(p)) return;
    both(p, () => {
      const side = clay.mirror ? -1 : 1;
      fan(root, out, chord, len * 1.15, width * 1.05, 0.045 + 0.02 * p.size, 4, (x) => 1 - 0.34 * x * x + 0.16 * x,
        (u) => [limbBone(pair, side as 1 | -1, 0), limbBone(pair, side as 1 | -1, 1), smooth(0.3, 0.75, u)]);
    });
    anchor(p, mid, len * 0.45);
  };

  for (const [i, p] of pairs.entries()) (land ? drawLeg : drawFin)(p, i);

  for (const p of g.parts) {
    if (!show(p) || p.kind === 'fins') continue;
    if (!near && quality < 1 && MINOR.has(p.kind)) continue;
    const f = frame(p), k = lvl(p);
    switch (p.kind) {
      case 'bigEyes': {
        const r = k * (0.06 + 0.3 * f.r);
        anchor(p, drawEye(p, r, true), r * 1.1);
        break;
      }
      case 'whiskers': {
        const count = near ? 1 + p.level : 1;
        both(p, () => {
          for (let i = 0; i < count; i++) {
            const spread = (i - (count - 1) / 2) * 0.5;
            const dir = unit(add(add(f.n, f.f, 0.75), f.s, spread));
            const len = k * (0.3 + 0.55 * f.r);
            const pts: V3[] = [], rs: number[] = [];
            const m = n(7, 2);
            for (let j = 0; j <= m; j++) {
              const u = j / m;
              pts.push(add(add(add(f.o, dir, len * u), [0, -1, 0], len * 0.45 * u * u), f.f, -len * 0.5 * u * u * u));
              rs.push(0.02 * (1 - 0.6 * u) * (0.7 + 0.3 * k));
            }
            clay.tube(pts, rs, n(5, 3), (u) => ({ c: mix(shade(base, 0.85), accent, u), g: 0 }), f.bind);
            if (near) clay.blob(pts[m]!, [0.028, 0, 0], [0, 0.028, 0], [0, 0, 0.028], 5, 6, flat(glowRgb, gp), f.bind);
          }
        });
        anchor(p, add(f.o, f.n, 0.1), 0.14);
        break;
      }
      case 'simpleMouth': {
        openMouth(f);
        const r = k * (0.05 + 0.3 * f.r);
        lips(f, r, 0.62, r * 0.17, shade(base, 0.72));
        anchor(p, f.o, r);
        break;
      }
      case 'herbivoreMouth': {
        openMouth(f);
        const r = k * (0.055 + 0.32 * f.r);
        lips(f, r, 0.72, r * 0.36, mix(accent, FLESH, 0.45));
        if (near) {
          for (const x of [-0.75, 0.75]) {
            const q = add(add(f.o, f.s, x * r * 1.1), f.n, r * 0.2);
            clay.blob(q, scale(f.s, r * 0.3), scale(f.f, r * 0.3), scale(f.n, r * 0.3), 5, 7, flat(mix(accent, FLESH, 0.3)), f.bind);
          }
        }
        anchor(p, f.o, r * 1.2);
        break;
      }
      case 'predatorJaw': {
        openMouth(f);
        const r = k * (0.06 + 0.36 * f.r);
        lips(f, r, 0.7, r * 0.16, shade(base, 0.55));
        if (near) {
          const teeth = 3 + p.level;
          for (let i = 0; i < teeth; i++) {
            const x = ((i + 0.5) / teeth - 0.5) * 1.5;
            cone(f, add(add(f.o, f.s, x * r), f.f, r * (0.62 - 0.35 * x * x)), unit(add(f.n, f.f, -0.9)), scale(f.f, -0.2), r * 0.5, r * 0.13, flat(BONE_CLAY));
          }
        }
        // Two sickles close from the sides.
        for (const x of [-1, 1]) {
          const s = scale(f.s, x);
          const from = add(add(f.o, s, r * 0.95), f.f, -r * 0.15);
          const jaw = BONES.mouth + 1 + mouth!.jaws.push(from) - 1;
          rest[jaw] = from;
          const pts: V3[] = [], rs: number[] = [];
          const m = n(9, 2);
          for (let j = 0; j <= m; j++) {
            const u = j / m, ang = u * 2.0;
            pts.push(add(add(from, s, r * 0.55 * Math.sin(ang) - r * 0.6 * u), f.n, r * (0.15 + 1.25 * Math.sin(u * 1.55))));
            rs.push(Math.max(0.001, r * 0.24 * (1 - u ** 1.8)));
          }
          clay.tube(pts, rs, n(8, 3), boneFade(), [jaw, jaw, 0]);
        }
        anchor(p, add(f.o, f.n, r * 0.3), r * 1.2);
        break;
      }
      case 'tailFin': {
        if (land) {
          drawTail(tailLen, 0.75 * tailRoot() * (0.7 + 0.3 * p.width), true, p);
        } else {
          // One upright fan with longer upper and lower lobes.
          const up = turn([0, -back[2], back[1]], [1, 0, 0], 0.35 * p.tilt);
          fan(add(tip, back, -0.06), back, up, tailLen * 1.25, tailLen * (0.62 + 0.38 * p.width), 0.06, 7,
            (x) => 0.7 + 0.42 * Math.abs(x) ** 1.7, (u) => tailBind(0.08 + u * 0.92));
        }
        anchor(p, add(tip, back, tailLen * 0.45), tailLen * 0.5, 0.99);
        break;
      }
      case 'flagellum':
        drawTail(tailLen, 0.42 * tailRoot(), false, p);
        anchor(p, add(tip, back, tailLen * 0.4), tailLen * 0.35, 0.99);
        break;
      case 'sail': {
        const half = 0.17 * (0.7 + 0.3 * k), m = n(16, 4);
        const t0 = Math.max(0.06, p.t - half), t1 = Math.min(0.95, p.t + half);
        const at = (u: number) => lerp(t0, t1, u);
        const st = Array.from({ length: m + 1 }, (_, i): Station => {
          const u = i / m, t = at(u), nn = shape.normal(t, 0), o = shape.point(t, 0, -0.03);
          const h = k * (0.14 + 0.75 * f.r) * Math.sin(Math.min(1, u * 1.08 + 0.02) * Math.PI) ** 0.6 * (1 - 0.25 * u) * (near ? 1 + 0.09 * Math.cos(i * Math.PI) : 1);
          return { c: o, x: [0.028 * (near && i % 2 === 0 ? 1.7 : 0.8), 0, 0], y: scale(unit(add(nn, [0, 0, -1], 0.35)), Math.max(0.01, h)) };
        });
        clay.loft(st, n(12, 4), (_u, v) => {
          const top = Math.max(0, Math.sin(v * Math.PI * 2));
          return { c: mix(shade(base, 0.9), accent, smooth(0.2, 0.8, top)), g: smooth(0.85, 1, top) * gp * 0.8 };
        }, (u) => bindAt(at(u)));
        anchor(p, add(f.o, f.n, k * 0.4 * f.r), k * (0.1 + 0.4 * f.r));
        break;
      }
      case 'gills': {
        both(p, () => {
          for (let i = 0; i < n(2 + p.level, 1); i++) {
            const t = p.t + (i - 1) * 0.036;
            const m = n(7, 2), span = 0.62 * (0.7 + 0.3 * k);
            const pts: V3[] = [], rs: number[] = [];
            for (let j = 0; j <= m; j++) {
              const u = j / m;
              pts.push(shape.point(t - 0.02 * Math.sin(u * Math.PI), p.a + (u - 0.5) * span, 0.012));
              rs.push(0.005 + 0.024 * k * Math.sin(u * Math.PI));
            }
            clay.tube(pts, rs, n(6, 3), (_u, v) => ({ c: v > 0.5 ? FLESH : shade(base, 0.82), g: 0 }), bindAt(t));
          }
        });
        anchor(p, f.o, 0.14 * k);
        break;
      }
      case 'spikes': {
        const count = near ? 2 + p.level : 2;
        both(p, () => {
          for (let i = 0; i < count; i++) {
            const u = (i / (count - 1) - 0.5) * 2;
            const o = add(f.o, f.f, u * (0.09 + 0.1 * f.r) * k);
            const len = k * (0.14 + 0.36 * f.r) * (1 - 0.25 * Math.abs(u));
            cone(f, add(o, f.n, -0.03 - 0.12 * f.r * Math.abs(u)), unit(add(f.n, f.f, -0.35)), scale(f.f, -0.35), len, 0.028 + 0.05 * f.r * k, boneFade());
          }
        });
        anchor(p, add(f.o, f.n, 0.08 * k), 0.13 * k);
        break;
      }
      case 'ramHead': {
        const r = k * (0.05 + 0.5 * f.r);
        const c = add(f.o, f.n, r * 0.05);
        clay.blob(c, scale(f.s, r * 1.05), scale(f.f, r * 0.8), scale(f.n, r * 0.42), n(8, 3), n(14, 5), flat(shade(BONE_CLAY, 0.8)), f.bind);
        for (let i = 0; i < n(3, 0); i++) {
          const x = (i - 1) * 0.55;
          const q = add(add(add(c, f.s, x * r), f.n, r * (0.36 - 0.12 * Math.abs(i - 1))), f.f, r * 0.12);
          clay.blob(q, scale(f.s, r * 0.27), scale(f.f, r * 0.33), scale(f.n, r * 0.24), 6, 9, flat(BONE_CLAY), f.bind);
        }
        anchor(p, c, r);
        break;
      }
      case 'strongTail': {
        const q = shape.point(0.8, 0.5, 0.05);
        anchor(p, q, 0.16, 0.8);
        break;
      }
      case 'shell': {
        const plates = n(4 + p.level, 2), m = n(5, 2), w = n(12, 4);
        for (let i = 0; i < plates; i++) {
          const t0 = 0.16 + (0.62 * i) / plates, t1 = t0 + 0.62 / plates + 0.045;
          const rows: V3[][] = [];
          for (let j = 0; j <= m; j++) {
            const u = j / m, t = lerp(t0, t1, u);
            rows.push(Array.from({ length: w + 1 }, (_, q) => {
              const x = (q / w) * 2 - 1;
              const edge = (1 - x ** 6) * smooth(-0.02, 0.18, u);
              return shape.point(t, x * 1.62, -0.03 + k * (0.075 + 0.035 * u) * edge);
            }));
          }
          // Folded rear rim gives the plate its thickness.
          rows.push(Array.from({ length: w + 1 }, (_, q) => shape.point(t1 - 0.004, ((q / w) * 2 - 1) * 1.6, -0.03)));
          clay.sheet(rows, (r) => { const c = shape.axis(lerp(t0, t1, Math.min(1, r / m))); return [0, c.y, c.z]; },
            (u, v) => ({ c: mix(shade(accent, 0.62), shade(mix(accent, BONE_CLAY, 0.35), 0.95), smooth(0.05, 0.6, u) * (1 - 0.35 * Math.abs(v * 2 - 1))), g: 0 }),
            (u) => bindAt(lerp(t0, t1, Math.min(1, (u * (m + 1)) / m))), false);
        }
        anchor(p, shape.point(0.48, 0, 0.08), 0.2, 0.48);
        break;
      }
      case 'inkSac': {
        const r = k * (0.05 + 0.28 * f.r);
        both(p, () => {
          const c = add(f.o, f.n, r * 0.45);
          clay.blob(c, scale(f.s, r * 0.85), scale(f.n, r * 0.85), scale(f.f, r * 1.15), n(8, 3), n(12, 4),
            (u, v) => ({ c: mix(INK, srgb(0x5a4a8a), 0.5 + 0.5 * Math.sin(v * 25 + u * 5)), g: 0 }), f.bind);
          if (near) cone(f, add(c, f.f, -r * 0.85), scale(f.f, -1), scale(f.n, 0.2), r * 0.9, r * 0.35, flat(INK));
        });
        anchor(p, add(f.o, f.n, r * 0.4), r);
        break;
      }
      case 'lightPattern': {
        const count = n(5 + p.level, 0);
        for (let i = 0; i < count; i++) {
          const t = 0.2 + (0.62 * i) / (count - 1);
          for (const [a, q] of [[0.36 * Math.PI, 1], [0.6 * Math.PI, 0.65]] as const) {
            const e = frame(p, t + (q < 1 ? 0.04 : 0), a);
            const r = k * (0.018 + 0.055 * e.r) * q;
            for (const m of [false, true]) {
              clay.mirror = m;
              clay.blob(add(e.o, e.n, r * 0.1), scale(e.s, r), scale(e.f, r * 1.4), scale(e.n, r * 0.55), n(4, 2), n(7, 4), flat(mix(glowRgb, EYE_WHITE, 0.25), 1), e.bind);
            }
          }
        }
        clay.mirror = false;
        const e = shape.point(0.4, 0.36 * Math.PI);
        anchor(p, e, 0.12, 0.4);
        break;
      }
      case 'voiceSac': {
        const r = k * (0.06 + 0.52 * f.r);
        const c = add(f.o, f.n, r * 0.28);
        clay.blob(c, scale(f.s, r), scale(f.f, r * 1.05), scale(f.n, r * 0.85), n(10, 3), n(16, 5), (u, v) => ({
          c: mix(mix(accent, FLESH, 0.35), shade(EYE_WHITE, 0.95), smooth(0.2, 0.9, Math.sin(v * Math.PI * 12) * 0.5 + 0.5) * 0.5),
          g: (1 - smooth(0, 0.35, u)) * gp * 0.5,
        }), f.bind);
        anchor(p, c, r);
        break;
      }
      case 'healingSlime': {
        const rng = new Rng(g.seed + 77);
        const count = n(9 + 4 * p.level, 0);
        for (let i = 0; i < count; i++) {
          const e = frame(p, 0.12 + 0.76 * ((i + 0.5) / count), rng.range(-1.9, 1.9));
          const r = k * (0.02 + 0.1 * e.r) * rng.range(0.6, 1.3);
          clay.blob(add(e.o, e.n, r * 0.1), scale(e.s, r), scale(e.f, r * 1.1), scale(e.n, r * 0.6), n(4, 2), n(7, 4), flat(MINT, 0.22), e.bind);
        }
        anchor(p, shape.point(0.6, 0.8), 0.12, 0.6);
        break;
      }
      case 'crest': {
        const count = n(4 + p.level, 3);
        for (let i = 0; i < count; i++) {
          const u = i / (count - 1), t = clamp(p.t + (u - 0.25) * 0.24, 0.03, 0.9);
          const nn = shape.normal(t, 0), o = shape.point(t, 0, -0.03), ax = shape.axis(t);
          const len = k * (0.16 + 0.75 * f.r) * (0.65 + 0.55 * Math.sin(u * 2.6 + 0.35));
          const rear: V3 = [0, ax.ty, ax.tz];
          leaf(o, unit(add(nn, rear, 0.25 + 0.5 * u + 0.5 * p.tilt)), rear, len, len * 0.24, 0.032, (q) => [
            0.7 * q * q, 0.3 + 0.75 * smooth(0.1, 0.75, q) - 0.75 * q ** 6,
          ], (q) => ({ c: mix(shade(accent, 0.75), mix(accent, glowRgb, 0.35), smooth(0.2, 0.9, q)), g: smooth(0.7, 1, q) * gp * 0.7 }), bindAt(t));
        }
        anchor(p, add(f.o, f.n, k * 0.35 * f.r), k * (0.1 + 0.35 * f.r));
        break;
      }
      case 'jet': {
        // A muscular funnel that spits water backwards.
        const r = k * (0.05 + 0.2 * f.r), out = unit(add(scale(f.f, -1), f.n, 0.42));
        both(p, () => {
          const c = add(f.o, f.n, r * 0.35), m = n(8, 2), pts: V3[] = [], rs: number[] = [];
          for (let i = 0; i <= m; i++) {
            const u = i / m;
            pts.push(add(add(c, f.f, r * 0.7), out, r * 3 * u));
            rs.push(r * (0.3 + 0.72 * Math.sin(Math.min(1, u * 1.7) * 1.57) - 0.42 * smooth(0.45, 0.85, u) + 0.4 * smooth(0.82, 1, u)));
          }
          clay.tube(pts, rs, n(13, 5), (u) => ({ c: mix(shade(accent, 0.75 + 0.3 * Math.max(0, Math.sin(u * 32))), shade(mix(accent, EYE_WHITE, 0.45), 1), smooth(0.8, 0.92, u)), g: smooth(0.9, 1, u) * gp * 0.4 }), f.bind);
          const end = pts[m]!, a1 = unit(cross(out, f.s)), a2 = cross(out, a1);
          clay.blob(end, scale(a1, r * 0.62), scale(a2, r * 0.62), scale(out, r * 0.1), n(4, 2), n(11, 5), flat(DARK), f.bind);
        });
        anchor(p, add(add(f.o, f.n, r * 0.6), f.f, -r), r * 1.5);
        break;
      }
      case 'electro': {
        // Rods with charged balls on a dark pad.
        const r = k * (0.05 + 0.22 * f.r), rods = near ? 2 + p.level : 2;
        both(p, () => {
          clay.blob(add(f.o, f.n, r * 0.06), scale(f.s, r * 0.95), scale(f.f, r * 1.35), scale(f.n, r * 0.36), n(6, 2), n(13, 5), flat(shade(INK, 1.3)), f.bind);
          for (let i = 0; i < rods; i++) {
            const u = rods === 1 ? 0 : (i / (rods - 1) - 0.5) * 2, o = add(f.o, f.f, u * r * 0.85), dir = unit(add(f.n, f.f, u * 0.5)), len = r * (1.35 - 0.3 * Math.abs(u));
            const pts = [0, 0.35, 0.7, 1].map((q) => add(o, dir, len * q));
            clay.tube(pts, [0.24, 0.17, 0.13, 0.1].map((q) => q * r), n(7, 3), (q) => ({ c: mix(shade(INK, 1.4), SPARK, smooth(0.3, 0.9, q)), g: 0.5 * q }), f.bind);
            const ball = r * 0.3;
            clay.blob(add(o, dir, len + ball * 0.4), scale(f.s, ball), scale(f.f, ball), scale(f.n, ball), n(6, 2), n(9, 4), flat(SPARK, 0.8), f.bind);
          }
        });
        anchor(p, add(f.o, f.n, r * 0.8), r * 1.3);
        break;
      }
      case 'poison': {
        // Swollen warts with dark mouths.
        const r = k * (0.04 + 0.2 * f.r), warts: [number, number, number][] = [[0, 0, 1], [0.95, 0.35, 0.62], [-0.8, 0.6, 0.55], [0.2, -1, 0.58], [-0.75, -0.6, 0.42], [0.95, -0.65, 0.36]];
        both(p, () => {
          for (const [x, y, q] of warts.slice(0, near ? 3 + p.level : 2)) {
            const c = add(add(add(f.o, f.s, x * r), f.f, y * r), f.n, r * (0.3 * q - 0.12 * Math.hypot(x, y)));
            clay.blob(c, scale(f.s, r * q * 0.85), scale(f.f, r * q * 0.85), scale(f.n, r * q * 0.95), n(8, 3), n(12, 5), (u) => ({ c: mix(VENOM, BRUISE, smooth(0.35, 0.8, u)), g: (1 - smooth(0, 0.4, u)) * 0.35 }), f.bind);
            if (near) clay.blob(add(c, f.n, r * q * 0.88), scale(f.s, r * q * 0.27), scale(f.f, r * q * 0.27), scale(f.n, r * q * 0.12), 4, 8, flat(shade(BRUISE, 0.45)), f.bind);
          }
        });
        anchor(p, add(f.o, f.n, r * 0.5), r * 1.3);
        break;
      }
      case 'sucker': {
        // A cup on a short arm that points forward.
        const r = k * (0.05 + 0.24 * f.r), out = unit(add(f.n, f.f, 0.9));
        both(p, () => {
          const a1 = unit(cross(out, [0, 1, 0.01])), a2 = cross(out, a1), c = add(f.o, out, r * 1.05), m = n(16, 6);
          clay.tube([add(f.o, out, -r * 0.2), add(f.o, out, r * 0.35), add(f.o, out, r * 0.8), c], [0.5, 0.36, 0.5, 0.8].map((q) => q * r), n(11, 5), (u) => ({ c: mix(shade(base, 0.9), FLESH, u), g: 0 }), f.bind);
          if (near) {
            const rim = Array.from({ length: m }, (_, i) => { const a = (i / m) * Math.PI * 2; return add(add(c, a1, Math.cos(a) * r * 0.8), a2, Math.sin(a) * r * 0.8); });
            clay.tube(rim, rim.map(() => r * 0.2), 7, flat(mix(FLESH, EYE_WHITE, 0.45)), f.bind, true);
            for (let i = 0; i < 4 + p.level; i++) {
              const a = (i / (4 + p.level)) * Math.PI * 2, d = add(scale(a1, Math.cos(a)), a2, Math.sin(a));
              cone(f, add(add(c, d, r * 0.62), out, r * 0.05), unit(add(out, d, -0.7)), [0, 0, 0], r * 0.42, r * 0.11, boneFade());
            }
          }
          clay.blob(add(c, out, r * 0.02), scale(a1, r * 0.72), scale(a2, r * 0.72), scale(out, r * 0.1), n(4, 2), n(12, 5), flat(DARK), f.bind);
        });
        anchor(p, add(f.o, out, r * 0.9), r * 1.1);
        break;
      }
      case 'chameleon':
        anchor(p, shape.point(0.5, 0.6), 0.14, 0.5);
        break;
      default: break;
    }
  }

  /** Thickness of the body where the tail starts. */
  function tailRoot(): number {
    return Math.max(0.06, shape.axis(0.93).h);
  }

  /** Everything drawn with this frame afterwards moves with the mouth bone. */
  function openMouth(f: Frame): void {
    rest[BONES.mouth] = f.o;
    // The side axis may point either way; the sign keeps "open" outwards.
    mouth = { t: f.t, p: f.o, up: f.f, sign: dot(cross(f.f, f.s), f.n) > 0 ? -1 : 1, jaws: [] };
    f.bind = [BONES.mouth, BONES.mouth, 0];
  }

  function lips(f: Frame, r: number, squash: number, thick: number, color: Rgb): void {
    const k = n(16, 6);
    const pts: V3[] = [];
    for (let i = 0; i < k; i++) {
      const a = (i / k) * Math.PI * 2;
      pts.push(add(add(add(f.o, f.s, Math.cos(a) * r), f.f, Math.sin(a) * r * squash), f.n, thick * 0.3 - r * 0.25 * Math.cos(a) ** 2));
    }
    if (near) clay.tube(pts, pts.map(() => thick), 7, flat(color), f.bind, true);
    clay.blob(add(f.o, f.n, -r * 0.05), scale(f.s, r * 0.98), scale(f.f, r * squash * 0.95), scale(f.n, r * 0.16), n(5, 2), n(12, 5), flat(DARK), f.bind);
  }

  function drawTail(len: number, r: number, tuft: boolean, p: PartGene): void {
    const m = n(12, 3);
    const pts: V3[] = [], rs: number[] = [];
    for (let i = 0; i <= m; i++) {
      const u = i / m;
      pts.push(add(tip, back, -r * 0.9 + (len + r * 0.9) * u));
      rs.push(Math.max(0.002, tuft ? r * (1 - 0.72 * u) : r * (1 - 0.65 * u) * (1 - u ** 14)));
    }
    clay.tube(pts, rs, n(9, 4), (u) => ({ c: mix(shade(base, 0.95), shade(accent, 0.9), smooth(0.4, 1, u)), g: tuft ? 0 : smooth(0.85, 1, u) * gp }), (u) => tailBind(u * 0.9));
    if (tuft) {
      const up: V3 = [0, -back[2], back[1]];
      leaf(add(tip, back, len * 0.86), back, up, len * 0.42, len * 0.17 * p.width, 0.05, (u) => [0, 0.25 + 0.85 * Math.sin(u * 2.6) - 0.35 * u ** 6],
        (u) => ({ c: mix(shade(accent, 0.8), accent, u), g: smooth(0.6, 1, u) * gp * 0.8 }), () => [BONES.tail + 2, BONES.tail + 2, 0]);
    }
  }

  return {
    form: opt.form, shape, stance, fins, eyes, mouth, rest, anchors,
    hasTail: tailPart !== undefined,
    position: new Float32Array(clay.pos),
    color: new Float32Array(clay.col),
    glow: Float32Array.from({ length: clay.glow.length * 3 }, (_, i) => clay.glow[Math.floor(i / 3)]! * glowRgb[i % 3]!),
    skinIndex: new Uint16Array(clay.skin),
    skinWeight: new Float32Array(clay.weight),
    index: new Uint32Array(clay.index),
    triangles: clay.triangles,
  };
}

function muscleSize(p: PartGene): number {
  return p.size * PART_RULES.levelPower[p.level - 1]!;
}
