import { BODY } from '../config/body';
import { PARTS, PART_RULES, type PartKind } from '../config/parts';
import { CLAY, GLOWS, PATTERNS } from '../config/skin';
import { clamp } from '../core/math';
import type { Genome, Level, PartGene, Vertebra } from './types';

export const cloneGenome = (g: Genome): Genome => structuredClone(g);

export function nextUid(g: Genome): number {
  return g.parts.reduce((m, p) => Math.max(m, p.uid), 0) + 1;
}

export function makePart(g: Genome, kind: PartKind, t?: number, a?: number): PartGene {
  const d = PARTS[kind];
  return placePart({ uid: nextUid(g), kind, level: 1, t: t ?? d.t, a: a ?? d.a, size: 1, tilt: 0, width: 1 });
}

/** Puts a part into its allowed place. */
export function placePart(p: PartGene): PartGene {
  const d = PARTS[p.kind];
  p.t = clamp(p.t, d.range[0], d.range[1]);
  let a = Math.abs(p.a) % (Math.PI * 2);
  if (a > Math.PI) a = Math.PI * 2 - a;
  const snap = PART_RULES.middleSnap;
  switch (d.placement) {
    case 'front': a = a < Math.PI / 2 ? 0 : Math.PI; break;
    case 'top': case 'tail': a = 0; break;
    case 'bottom': a = Math.PI; break;
    case 'pair': a = clamp(a, 0.35, Math.PI - 0.35); break;
    case 'any': a = a < snap ? 0 : a > Math.PI - snap ? Math.PI : a; break;
    case 'skin': a = d.a; break;
  }
  p.a = a;
  p.size = clamp(p.size, PART_RULES.minSize, PART_RULES.maxSize);
  p.width = d.hasWidth ? clamp(p.width, PART_RULES.minWidth, PART_RULES.maxWidth) : 1;
  p.tilt = clamp(p.tilt, -PART_RULES.maxTilt, PART_RULES.maxTilt);
  return p;
}

/** True when the part is drawn on both sides. */
export function isPaired(p: PartGene): boolean {
  const d = PARTS[p.kind];
  return d.placement === 'pair' || (d.placement === 'any' && p.a > 0 && p.a < Math.PI);
}

export const complexity = (g: Genome): number => g.parts.reduce((s, p) => s + PARTS[p.kind].complexity, 0);

export const finPairs = (g: Genome): PartGene[] =>
  g.parts.filter((p) => p.kind === 'fins').sort((a, b) => a.t - b.t);

/** Keeps vertebrae ordered, spaced and centred. `fixed` is the one the player is holding. */
export function relaxSpine(spine: Vertebra[], fixed = 0): void {
  for (const v of spine) {
    v.r = clamp(v.r, BODY.minRadius, BODY.maxRadius);
    v.flat = clamp(v.flat, BODY.minFlat, BODY.maxFlat);
    v.y = clamp(v.y, -BODY.maxLift, BODY.maxLift);
  }
  const link = (i: number, from: number, dir: 1 | -1) => {
    const a = spine[from]!, b = spine[i]!;
    const gap = clamp((b.z - a.z) * dir, BODY.minGap, BODY.maxGap);
    b.z = a.z + gap * dir;
    b.y = clamp(b.y, a.y - gap * BODY.maxSlope, a.y + gap * BODY.maxSlope);
  };
  for (let i = fixed + 1; i < spine.length; i++) link(i, i - 1, -1);
  for (let i = fixed - 1; i >= 0; i--) link(i, i + 1, 1);
}

/** Moves the body so that its middle is at zero. */
export function centreSpine(spine: Vertebra[]): void {
  const mid = (spine[0]!.z + spine[spine.length - 1]!.z) / 2;
  for (const v of spine) v.z -= mid;
}

const num = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

/** Turns any data, even a damaged save, into a valid genome. */
export function sanitizeGenome(raw: unknown): Genome {
  const src = (raw ?? {}) as Partial<Genome>;
  const base = defaultGenome();
  let spine: Vertebra[] = Array.isArray(src.spine)
    ? src.spine.slice(0, BODY.maxVertebrae).map((v, i) => ({
        z: num(v?.z, -i * 0.4), y: num(v?.y, 0), r: num(v?.r, 0.3), flat: num(v?.flat, 1),
      }))
    : [];
  if (spine.length < BODY.minVertebrae) spine = base.spine;
  relaxSpine(spine);
  centreSpine(spine);

  const g: Genome = { version: 1, seed: num(src.seed, base.seed) >>> 0, spine, parts: [], skin: base.skin };
  const s = (src.skin ?? {}) as Partial<Genome['skin']>;
  g.skin = {
    base: CLAY.includes(s.base!) ? s.base! : base.skin.base,
    accent: CLAY.includes(s.accent!) ? s.accent! : base.skin.accent,
    glow: GLOWS.includes(s.glow!) ? s.glow! : base.skin.glow,
    pattern: PATTERNS.includes(s.pattern!) ? s.pattern! : base.skin.pattern,
    glowPower: clamp(num(s.glowPower, base.skin.glowPower), 0, 1),
  };
  const uids = new Set<number>();
  for (const p of Array.isArray(src.parts) ? src.parts : []) {
    if (!p || !Object.hasOwn(PARTS, p.kind) || !canCarry(g, p.kind)) continue;
    let uid = Math.floor(num(p.uid, 0));
    if (uid < 1 || uids.has(uid)) uid = Math.max(0, ...uids) + 1;
    uids.add(uid);
    g.parts.push(placePart({
      uid, kind: p.kind, level: clamp(Math.round(num(p.level, 1)), 1, 3) as Level,
      t: num(p.t, PARTS[p.kind].t), a: num(p.a, PARTS[p.kind].a),
      size: num(p.size, 1), tilt: num(p.tilt, 0), width: num(p.width, 1),
    }));
  }
  return g;
}

/** Checks the count, slot and complexity limits for one more part. */
export function canCarry(g: Genome, kind: PartKind): boolean {
  const d = PARTS[kind];
  if (g.parts.filter((p) => p.kind === kind).length >= d.max) return false;
  if (d.slot && g.parts.some((p) => PARTS[p.kind].slot === d.slot)) return false;
  return complexity(g) + d.complexity <= PART_RULES.complexityLimit;
}

/** The fish a new player starts with. */
export function defaultGenome(): Genome {
  const g: Genome = {
    version: 1,
    seed: 7,
    spine: [
      { z: 1.0, y: 0.02, r: 0.27, flat: 0.95 },
      { z: 0.58, y: 0.06, r: 0.39, flat: 0.9 },
      { z: 0.1, y: 0.05, r: 0.4, flat: 0.85 },
      { z: -0.4, y: 0.02, r: 0.28, flat: 0.8 },
      { z: -0.85, y: 0.02, r: 0.16, flat: 0.8 },
    ],
    parts: [],
    skin: { base: CLAY[0]!, accent: CLAY[9]!, glow: GLOWS[0]!, pattern: 'belly', glowPower: 0.6 },
  };
  g.parts.push(makePart(g, 'simpleMouth'));
  g.parts.push(makePart(g, 'fins'));
  g.parts.push(makePart(g, 'tailFin'));
  centreSpine(g.spine);
  return g;
}
