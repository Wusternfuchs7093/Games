import type { Diet } from '../stages/stage';

/** The cell stage. Lengths are in units of the player's size class, so every size plays the same. */
export const CELL = {
  /** Size classes and how much bigger each next one is. */
  sizes: 5,
  step: 1.9,
  /** Growth of the body inside one size class. */
  swell: 0.28,
  /** Units of world visible from the top to the bottom of the screen. */
  view: 9.5,
  /** Everything lives in a ring around the player. */
  spawn: 8.5,
  despawn: 15,
  speed: 0.95,
  agility: 5,
  radius: 0.52,
  dashPower: 2.3,
  dashTime: 0.38,
  dashCost: 32,
  stamina: 100,
  staminaBack: 22,
  deathLoss: 0.1,
  /** Healing after a meal. */
  mealHeal: 5,
  regen: 0.8,
  regenDelay: 5,
  magnet: 0.95,
} as const;

export const CELL_FOOD = {
  plant: { grow: 0.0027, dna: 1 },
  meat: { grow: 0.0034, dna: 2 },
} as const;
export type CellFood = keyof typeof CELL_FOOD;

/** Share of the value each way of life gets from each food. Zero means it cannot be eaten. */
export const CELL_DIET: Record<Diet, Record<CellFood, number>> = {
  meat: { plant: 0, meat: 1.15 },
  plant: { plant: 1.15, meat: 0 },
  both: { plant: 0.8, meat: 0.8 },
};

export const CELL_WORLD = {
  plants: 22,
  scraps: 7,
  cells: 9,
  toxins: 3,
  murk: 3,
  toxinHurt: 12,
  /** A new body part floats by after every such share of the stage. */
  shardEvery: 0.105,
} as const;

export const CELL_FIGHT = {
  biteWait: 0.42,
  foeBiteWait: 1,
  /** Health of a cell as big as the player. */
  health: 17,
  foeBite: 13,
  spikes: 9,
  spikesWait: 0.5,
  /** Cells smaller than this share of the player are swallowed whole. */
  swallow: 0.62,
  notice: 4.6,
  chase: 5.5,
  rest: 4,
  knock: 3.2,
} as const;
