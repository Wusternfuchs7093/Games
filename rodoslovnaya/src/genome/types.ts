import type { PartKind } from '../config/parts';
import type { PatternId } from '../config/skin';

export type Level = 1 | 2 | 3;
/** Medium the body is built for. The same genome gives fins in water and legs on land. */
export type Form = 'water' | 'land';

export interface Vertebra {
  /** Position along the body; the head has the largest value. */
  z: number;
  /** Height above the middle line. */
  y: number;
  /** Half of the height of the body here. */
  r: number;
  /** Width divided by height. */
  flat: number;
}

export interface PartGene {
  uid: number;
  kind: PartKind;
  level: Level;
  /** Position from nose (0) to tail tip (1). */
  t: number;
  /** Angle around the body: 0 is the back, PI/2 the side, PI the belly. */
  a: number;
  size: number;
  tilt: number;
  width: number;
}

export interface Skin {
  base: number;
  accent: number;
  glow: number;
  pattern: PatternId;
  /** 0..1 */
  glowPower: number;
}

/** Plain data that fully describes a creature. */
export interface Genome {
  version: 1;
  /** Seed of the clay dents and pattern. */
  seed: number;
  spine: Vertebra[];
  parts: PartGene[];
  skin: Skin;
}
