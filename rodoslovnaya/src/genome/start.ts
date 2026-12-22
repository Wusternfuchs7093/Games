import { BODY } from '../config/body';
import { EDITOR } from '../config/editor';
import { PART_LIST, PARTS, type PartKind } from '../config/parts';
import { CLAY, GLOWS } from '../config/skin';
import type { Diet, Lineage } from '../stages/stage';
import { canCarry, centreSpine, cloneGenome, makePart, relaxSpine } from './genome';
import type { Genome, Vertebra } from './types';

const MOUTH: Record<Diet, PartKind> = { meat: 'predatorJaw', plant: 'herbivoreMouth', both: 'simpleMouth' };

/** Round body of a newborn cell. */
export function cellGenome(diet: Diet, base = CLAY[0]!, seed = 11): Genome {
  const g: Genome = {
    version: 1, seed,
    spine: [
      { z: 0.42, y: 0, r: 0.27, flat: 1.12 }, { z: 0.16, y: 0.02, r: 0.38, flat: 1.12 },
      { z: -0.14, y: 0.02, r: 0.35, flat: 1.1 }, { z: -0.44, y: 0, r: 0.2, flat: 1.05 },
    ],
    parts: [],
    skin: { base, accent: base === CLAY[9] ? CLAY[4]! : CLAY[9]!, glow: GLOWS[0]!, pattern: 'belly', glowPower: 0.6 },
  };
  g.parts.push(makePart(g, MOUTH[diet]), makePart(g, 'flagellum'));
  centreSpine(g.spine);
  return g;
}

export function newLineage(diet: Diet = 'both', name = '', base?: number): Lineage {
  return {
    name, diet, genome: cellGenome(diet, base), generation: 1, dna: EDITOR.startDna,
    unlocked: [MOUTH[diet], 'flagellum'], deeds: { plants: 0, meat: 0, wins: 0 },
  };
}

/** The mouth decides what the kin can eat. */
export function dietOf(g: Genome): Diet | null {
  const m = g.parts.find((p) => PARTS[p.kind].slot === 'mouth')?.kind;
  return m === 'predatorJaw' ? 'meat' : m === 'herbivoreMouth' ? 'plant' : m ? 'both' : null;
}

/** Same outline with another number of vertebrae and another length. */
export function resampleSpine(spine: readonly Vertebra[], n: number, length: number): Vertebra[] {
  const top = spine[0]!.z, len = top - spine[spine.length - 1]!.z;
  return Array.from({ length: n }, (_, k) => {
    const u = k / (n - 1), z = top - u * len;
    let i = 0;
    while (i < spine.length - 2 && spine[i + 1]!.z > z) i++;
    const a = spine[i]!, b = spine[i + 1]!, w = Math.min(1, Math.max(0, (a.z - z) / Math.max(1e-6, a.z - b.z)));
    const mix = (f: 'y' | 'r' | 'flat') => a[f] + (b[f] - a[f]) * w;
    return { z: length / 2 - u * length, y: mix('y'), r: mix('r'), flat: mix('flat') };
  });
}

/** The grown cell becomes a fish: a longer body, fins instead of the flagellum. Everything else stays. */
export function toFish(cell: Genome): Genome {
  const g = cloneGenome(cell);
  const len = g.spine[0]!.z - g.spine[g.spine.length - 1]!.z;
  g.spine = resampleSpine(g.spine, Math.min(BODY.maxVertebrae, Math.max(5, g.spine.length)), Math.max(1.7, len));
  const last = g.spine.length - 1;
  g.spine.forEach((v, i) => { v.r *= 1 - 0.35 * Math.max(0, i / last - 0.5); v.flat *= 0.85; });
  relaxSpine(g.spine);
  centreSpine(g.spine);
  g.parts = g.parts.filter((p) => p.kind !== 'flagellum');
  for (const kind of ['tailFin', 'fins'] as const) if (!g.parts.some((p) => p.kind === kind) && canCarry(g, kind)) g.parts.push(makePart(g, kind));
  return g;
}

/** Parts that every fish has without searching. */
export const FISH_PARTS: readonly PartKind[] = ['fins', 'tailFin', 'gills', 'simpleMouth'];

/** Parts that can still be found on this stage, cheap ones first. */
export function lockedParts(l: Lineage, cell: boolean): PartKind[] {
  return PART_LIST.filter((p) => (!cell || p.cell) && !l.unlocked.includes(p.kind)).sort((a, b) => a.cost - b.cost).map((p) => p.kind);
}

export function unlock(l: Lineage, ...kinds: PartKind[]): void {
  for (const k of kinds) if (!l.unlocked.includes(k)) l.unlocked.push(k);
}
