import { BODY } from '../config/body';
import { CATEGORIES, PARTS, PART_LIST, PART_RULES, type PartKind } from '../config/parts';
import { CLAY, GLOWS, PATTERNS } from '../config/skin';
import { Rng } from '../core/rng';
import { partPrice } from './economy';
import { canCarry, centreSpine, makePart, placePart, relaxSpine } from './genome';
import type { Genome, Vertebra } from './types';

/** A random valid body. The same seed and budget always give the same creature. */
export function randomGenome(seed: number, budget = Infinity, rules: { allowed?: ReadonlySet<PartKind>; cell?: boolean } = {}): Genome {
  const r = new Rng(seed);
  const { cell = false } = rules, may = (k: PartKind) => (rules.allowed?.has(k) ?? true) && (!cell || PARTS[k].cell);
  const n = cell ? 4 : r.int(BODY.minVertebrae, BODY.maxVertebrae);
  const thick = cell ? r.range(0.27, 0.42) : r.range(0.2, 0.46);
  const peak = r.range(0.15, 0.6);
  const flat = r.range(0.7, 1.35);
  const arch = r.range(-0.22, 0.3);
  const gap = cell ? r.range(0.24, 0.34) : r.range(0.28, 0.52);
  const spine: Vertebra[] = [];
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1);
    const bulge = u < peak ? 0.62 + 0.38 * (u / peak) : 1 - 0.72 * ((u - peak) / (1 - peak)) ** 1.2;
    spine.push({
      z: -i * gap,
      y: arch * Math.sin(u * Math.PI) + r.range(-0.07, 0.07),
      r: thick * bulge * r.range(0.86, 1.16),
      flat: flat * r.range(0.9, 1.1),
    });
  }
  relaxSpine(spine);
  centreSpine(spine);
  const base = r.pick(CLAY);
  const g: Genome = {
    version: 1,
    seed: seed >>> 0,
    spine,
    parts: [],
    skin: {
      base,
      accent: r.pick(CLAY.filter((c) => c !== base)),
      glow: r.pick(GLOWS),
      pattern: r.pick(PATTERNS),
      glowPower: r.range(0.3, 1),
    },
  };

  let spent = 0;
  const tryAdd = (kind: PartKind | undefined, t?: number): void => {
    if (!kind || !may(kind)) return;
    const d = PARTS[kind];
    if (!canCarry(g, kind) || spent + d.cost > budget) return;
    const p = makePart(g, kind, t ?? d.t + r.range(-0.08, 0.08), d.a + r.range(-0.35, 0.35));
    p.size = r.range(0.75, 1.4);
    p.width = r.range(PART_RULES.minWidth, PART_RULES.maxWidth);
    p.tilt = r.range(-0.5, 0.5);
    if (r.chance(0.2)) p.level = 2;
    if (spent + partPrice(p) > budget) p.level = 1;
    spent += partPrice(p);
    g.parts.push(placePart(p));
  };

  // An empty list gives nothing, so rare parts that are not found yet are simply skipped.
  const pick = (list: readonly (typeof PART_LIST)[number][]) => (list.length ? r.pick(list).kind : undefined);
  tryAdd(pick(PART_LIST.filter((p) => p.category === 'mouth' && may(p.kind))));
  const pairs = r.pick([0, 1, 1, 2, 2, 2, 3, 3]);
  for (let i = 0; i < pairs; i++) tryAdd('fins', pairs === 1 ? r.range(0.3, 0.6) : 0.27 + (0.48 * i) / (pairs - 1) + r.range(-0.03, 0.03));
  if (r.chance(0.8)) tryAdd(r.chance(0.8) && may('tailFin') ? 'tailFin' : 'flagellum');
  const extra = r.int(1, 5);
  for (let i = 0; i < extra; i++) {
    const cat = r.pick(CATEGORIES.filter((c) => c !== 'mouth'));
    tryAdd(pick(PART_LIST.filter((p) => p.category === cat && p.kind !== 'fins' && p.slot === undefined && may(p.kind))));
  }
  return g;
}
