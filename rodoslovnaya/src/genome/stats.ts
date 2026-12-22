import { EFFECTS as E, PART_RULES, PARTS, type PartKind } from '../config/parts';
import { clamp } from '../core/math';
import type { Form, Genome, PartGene } from './types';

export interface Stats {
  health: number;
  /** Metres per second. */
  speed: number;
  /** Radians per second. */
  turn: number;
  bite: number;
  armor: number;
  /** Metres. */
  view: number;
  /** 1 is normal, lower is harder to notice. */
  visibility: number;
}

export const power = (p: PartGene): number => PART_RULES.levelPower[p.level - 1]!;

/** How well the mouth uses food: 1 at the first level. */
export function mouthPower(g: Genome): number {
  const m = g.parts.find((p) => PARTS[p.kind].slot === 'mouth');
  return m ? mouthUse(power(m)) : 1;
}
export const mouthUse = (p: number): number => 0.5 + 0.5 * p;

/** Everything the body can do, computed from the genome alone. */
export function computeStats(g: Genome, form: Form): Stats {
  const all = (k: PartKind) => g.parts.filter((p) => p.kind === k);
  const sum = (k: PartKind) => all(k).reduce((s, p) => s + power(p), 0);
  const len = g.spine[0]!.z - g.spine[g.spine.length - 1]!.z;

  let volume = 0;
  let area = 0;
  for (let i = 1; i < g.spine.length; i++) {
    const a = g.spine[i - 1]!, b = g.spine[i]!;
    const gap = a.z - b.z;
    volume += (Math.PI * (a.r * a.r * a.flat + b.r * b.r * b.flat) * gap) / 2;
    area = Math.max(area, Math.PI * a.r * a.r * a.flat, Math.PI * b.r * b.r * b.flat);
  }
  /** Long and slim bodies slip better, short and round ones turn better. */
  const slim = clamp(len / (Math.sqrt(area / Math.PI) * 2) / 3, 0.55, 1.5);

  const fins = all('fins');
  let speed: number;
  let turn: number;
  if (form === 'water') {
    speed = E.waterSpeed * (0.72 + 0.28 * slim);
    speed *= 1 + fins.reduce((s, p) => s + E.finSpeed * p.size * power(p), 0);
    speed *= 1 + E.tailFinSpeed * all('tailFin').reduce((s, p) => s + p.size * power(p), 0) + E.flagellumSpeed * sum('flagellum');
    speed *= 1 + E.strongTailSpeed * sum('strongTail');
    turn = (E.waterTurn / (0.6 + 0.4 * slim)) * (1 + fins.reduce((s, p) => s + E.finTurn * p.width * p.size * power(p) * 0.6, 0));
    turn *= 1 + E.sailTurn * sum('sail');
  } else {
    if (fins.length === 0) {
      speed = E.crawlSpeed * (0.8 + 0.2 * slim);
    } else {
      // Narrow limbs are quick, wide ones are strong.
      const leg = fins.reduce((s, p) => s + p.size * (1.35 - 0.35 * p.width) * (0.8 + 0.2 * power(p)), 0) / fins.length;
      speed = E.landSpeed * (0.45 + 0.55 * leg) * [0, 0.85, 1.12, 1][fins.length]!;
    }
    turn = (E.landTurn / (0.6 + 0.4 * slim)) * [0.8, 1, 1.05, 1.15][fins.length]!;
  }
  const shell = all('shell');
  if (shell.length) speed *= 1 - E.shellSlow;

  const bite = Math.max(
    E.baseBite,
    E.simpleMouthBite * sum('simpleMouth'),
    E.herbivoreMouthBite * sum('herbivoreMouth'),
    E.predatorJawBite * sum('predatorJaw'),
  );
  const width = fins.reduce((s, p) => s + p.width * p.size, 0);
  return {
    health: E.baseHealth + E.healthPerVolume * volume,
    speed,
    turn,
    bite: form === 'land' ? bite * (1 + 0.05 * width) : bite,
    armor: E.shellArmor * sum('shell'),
    view: E.baseView * (1 + E.bigEyesView * sum('bigEyes')),
    visibility: clamp(
      (1 - E.chameleonHide * sum('chameleon')) * (form === 'land' && fins.length === 0 ? 1 - E.crawlHide : 1),
      0.2, 1,
    ),
  };
}
