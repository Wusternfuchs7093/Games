/** Every body part of the game with its price and base effect. */

export type InstinctId = 'aggression' | 'bond' | 'cunning';

export type PartKind =
  | 'predatorJaw' | 'ramHead' | 'spikes' | 'strongTail' | 'shell'
  | 'herbivoreMouth' | 'lightPattern' | 'voiceSac' | 'healingSlime' | 'crest'
  | 'whiskers' | 'chameleon' | 'inkSac' | 'sail' | 'bigEyes'
  | 'flagellum' | 'fins' | 'tailFin' | 'gills' | 'simpleMouth';

export type PartCategory = 'mouth' | 'senses' | 'move' | 'fight' | 'special';

/**
 * Where a part may sit:
 * front - on the nose, on the middle line; tail - on the very end;
 * pair - always mirrored; any - mirrored unless placed on the middle line;
 * top / bottom - only on the middle line; skin - covers the whole body.
 */
export type Placement = 'front' | 'tail' | 'pair' | 'any' | 'top' | 'bottom' | 'skin';

export interface PartDef {
  kind: PartKind;
  category: PartCategory;
  instinct: InstinctId | null;
  cost: number;
  complexity: number;
  placement: Placement;
  /** How many of these one body can carry. */
  max: number;
  /** Only one part of the same slot fits; a new one replaces the old one. */
  slot?: 'mouth' | 'tail';
  /** Available in the cell stage. */
  cell: boolean;
  /** Default position along the body and around it. */
  t: number;
  a: number;
  /** Allowed range along the body. */
  range: [number, number];
  /** Has a separate width control. */
  hasWidth?: boolean;
}

const HALF = Math.PI / 2;

const list: PartDef[] = [
  { kind: 'simpleMouth', category: 'mouth', instinct: null, cost: 10, complexity: 1, placement: 'front', max: 1, slot: 'mouth', cell: true, t: 0.03, a: Math.PI, range: [0.005, 0.12] },
  { kind: 'predatorJaw', category: 'mouth', instinct: 'aggression', cost: 30, complexity: 2, placement: 'front', max: 1, slot: 'mouth', cell: true, t: 0.03, a: Math.PI, range: [0.005, 0.12] },
  { kind: 'herbivoreMouth', category: 'mouth', instinct: 'bond', cost: 25, complexity: 1, placement: 'front', max: 1, slot: 'mouth', cell: true, t: 0.03, a: Math.PI, range: [0.005, 0.12] },

  { kind: 'bigEyes', category: 'senses', instinct: 'cunning', cost: 35, complexity: 1, placement: 'any', max: 2, cell: true, t: 0.14, a: 1.05, range: [0.05, 0.6] },
  { kind: 'whiskers', category: 'senses', instinct: 'cunning', cost: 30, complexity: 1, placement: 'pair', max: 2, cell: true, t: 0.07, a: 1.9, range: [0.03, 0.95] },

  { kind: 'fins', category: 'move', instinct: null, cost: 20, complexity: 2, placement: 'pair', max: 3, cell: false, t: 0.36, a: 1.95, range: [0.16, 0.84], hasWidth: true },
  { kind: 'tailFin', category: 'move', instinct: null, cost: 20, complexity: 2, placement: 'tail', max: 1, slot: 'tail', cell: false, t: 1, a: 0, range: [1, 1], hasWidth: true },
  { kind: 'flagellum', category: 'move', instinct: null, cost: 15, complexity: 1, placement: 'tail', max: 1, slot: 'tail', cell: true, t: 1, a: 0, range: [1, 1] },
  { kind: 'sail', category: 'move', instinct: 'cunning', cost: 40, complexity: 2, placement: 'top', max: 1, cell: false, t: 0.45, a: 0, range: [0.2, 0.75] },
  { kind: 'gills', category: 'move', instinct: null, cost: 15, complexity: 1, placement: 'pair', max: 1, cell: false, t: 0.24, a: HALF, range: [0.14, 0.45] },

  { kind: 'spikes', category: 'fight', instinct: 'aggression', cost: 35, complexity: 2, placement: 'any', max: 3, cell: true, t: 0.55, a: 0.5, range: [0.06, 0.96] },
  { kind: 'ramHead', category: 'fight', instinct: 'aggression', cost: 45, complexity: 3, placement: 'top', max: 1, cell: false, t: 0.09, a: 0, range: [0.03, 0.2] },
  { kind: 'strongTail', category: 'fight', instinct: 'aggression', cost: 40, complexity: 3, placement: 'skin', max: 1, cell: false, t: 0.85, a: 0, range: [0.85, 0.85] },
  { kind: 'shell', category: 'fight', instinct: 'aggression', cost: 50, complexity: 3, placement: 'skin', max: 1, cell: false, t: 0.48, a: 0, range: [0.48, 0.48] },
  { kind: 'inkSac', category: 'fight', instinct: 'cunning', cost: 45, complexity: 2, placement: 'any', max: 1, cell: false, t: 0.8, a: Math.PI, range: [0.3, 0.92] },

  { kind: 'lightPattern', category: 'special', instinct: 'bond', cost: 30, complexity: 1, placement: 'skin', max: 1, cell: true, t: 0.4, a: HALF, range: [0.4, 0.4] },
  { kind: 'voiceSac', category: 'special', instinct: 'bond', cost: 40, complexity: 2, placement: 'bottom', max: 1, cell: false, t: 0.17, a: Math.PI, range: [0.1, 0.4] },
  { kind: 'healingSlime', category: 'special', instinct: 'bond', cost: 45, complexity: 2, placement: 'skin', max: 1, cell: true, t: 0.6, a: 0.8, range: [0.6, 0.6] },
  { kind: 'crest', category: 'special', instinct: 'bond', cost: 60, complexity: 3, placement: 'top', max: 1, cell: false, t: 0.16, a: 0, range: [0.08, 0.6] },
  { kind: 'chameleon', category: 'special', instinct: 'cunning', cost: 50, complexity: 2, placement: 'skin', max: 1, cell: false, t: 0.5, a: 0.6, range: [0.5, 0.5] },
];

export const PART_LIST: readonly PartDef[] = list;
export const PARTS = Object.fromEntries(list.map((p) => [p.kind, p])) as Record<PartKind, PartDef>;
export const CATEGORIES: readonly PartCategory[] = ['mouth', 'senses', 'move', 'fight', 'special'];

export const PART_RULES = {
  complexityLimit: 24,
  /** Full price of a part at levels 1, 2 and 3 relative to the base price. */
  levelPrice: [1, 1.8, 3],
  /** Strength of a part at levels 1, 2 and 3. */
  levelPower: [1, 1.4, 1.8],
  /** Returned for a part that was bought in an earlier generation. */
  lateRefund: 0.5,
  minSize: 0.6,
  maxSize: 1.6,
  minWidth: 0.5,
  maxWidth: 1.7,
  maxTilt: 1.2,
  /** Closer than this to the middle line a part becomes single, radians. */
  middleSnap: 0.3,
} as const;

/** Numbers behind the stats panel. */
export const EFFECTS = {
  baseHealth: 60,
  healthPerVolume: 55,
  baseBite: 3,
  simpleMouthBite: 5,
  herbivoreMouthBite: 4,
  predatorJawBite: 12,
  ramDamage: 20,
  tailSwipe: 10,
  shellArmor: 3,
  shellSlow: 0.08,
  spikesReturn: 0.2,
  strongTailSpeed: 0.15,
  sailTurn: 0.3,
  bigEyesView: 0.25,
  baseView: 24,
  chameleonHide: 0.3,
  crawlHide: 0.2,
  healPerSecond: 2,
  waterSpeed: 3.2,
  finSpeed: 0.12,
  tailFinSpeed: 0.35,
  flagellumSpeed: 0.18,
  finTurn: 0.22,
  waterTurn: 1.7,
  landSpeed: 2.2,
  crawlSpeed: 1.25,
  landTurn: 2.1,
} as const;
