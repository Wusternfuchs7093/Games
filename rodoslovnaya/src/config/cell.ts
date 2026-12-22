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
  dashPower: 2.4,
  dashTime: 0.38,
  /** Energy exists only for owners of a jet. */
  dashCost: 36,
  stamina: 100,
  staminaBack: 15,
  deathLoss: 0.1,
  regen: 0.6,
  regenDelay: 6,
  /** Nobody hunts a newborn for so many seconds. */
  peace: 4,
} as const;

/** `grow` is a share of the whole stage, `chew` seconds of a meal, `bites` how many times the mouth closes. */
export const CELL_FOOD = {
  plant: { grow: 0.0044, dna: 3, heal: 3, chew: 0.42, bites: 2 },
  meat: { grow: 0.0068, dna: 4, heal: 4, chew: 0.5, bites: 2 },
  /** A small cell swallowed whole. */
  prey: { grow: 0.0105, dna: 6, heal: 8, chew: 0.85, bites: 3 },
} as const;
export type CellFood = 'plant' | 'meat';

/** Share of the value each way of life gets from each food. Zero means it cannot be eaten. */
export const CELL_DIET: Record<Diet, Record<CellFood, number>> = {
  meat: { plant: 0, meat: 1.15 },
  plant: { plant: 1.1, meat: 0 },
  both: { plant: 0.95, meat: 0.85 },
};

export const CELL_WORLD = {
  /** Clusters of algae, loose crumbs and scraps of somebody's lunch around the player. */
  algae: { meat: 2, plant: 3, both: 3 } as Record<Diet, number>,
  crumbs: 3,
  scraps: 2,
  cells: 8,
  toxins: 2,
  murk: 2,
  toxinHurt: 12,
  /** Pieces of meat that may float at once. */
  maxMeat: 26,
  /** Meteorites fall when this share of the stage is behind. */
  meteors: [0.5, 0.8],
  meteorTime: 2.4,
  meteorHurt: 14,
} as const;

/** Where body parts come from. */
export const CELL_LOOT = {
  /** Chance that a beaten cell drops its part, and how much luck grows with every empty kill. */
  kill: 0.3,
  luck: 0.2,
  /** Chance that a new cluster of algae hides a part. */
  bud: { meat: 0, plant: 0.5, both: 0.2 } as Record<Diet, number>,
  remains: 0.35,
  /** Seconds between big leaders that surely drop their part, and between remains of somebody's meal. */
  leader: { meat: 35, plant: 80, both: 50 } as Record<Diet, number>,
  remainsEvery: 45,
} as const;

export const CELL_FIGHT = {
  /** Health of a cell as big as the player. */
  health: 36,
  biteBase: 5,
  bitePower: 0.95,
  biteWait: 0.55,
  /** Teeth hold for a moment before the piece comes off. */
  grip: 0.2,
  /** Everything slows down for a blink when a bite lands. */
  freeze: 0.075,
  /** Bites one after another get stronger. */
  combo: [1, 1.25, 1.5],
  comboTime: 2.8,
  /** From behind, or at one that sees nothing or is dizzy. */
  crit: 1.7,
  /** Head against head with a hunter. */
  clash: 0.55,
  clashHurt: 6,
  foeBite: 19,
  /** A bump in a dash. */
  ram: 9,
  touchWait: 0.6,
  /** What gets through the shell from the sides and from behind. */
  shell: 0.35,
  /** Cells smaller than this share of the player are swallowed whole. */
  swallow: 0.62,
  notice: 5.2,
  /** The attack of a hunter: circles, shows where it will jump, jumps, and pays for a miss. */
  ring: 2.3,
  windup: 0.62,
  bigWindup: 0.85,
  /** The aim is fixed for the last part of the windup. */
  locked: 0.24,
  lunge: 0.44,
  lungeSpeed: 8.4,
  dazed: 1.8,
  rest: 2.2,
  breath: 1.8,
  knock: 3.4,
  zapTime: 0.95,
  zapRange: 2,
  zapWait: 7,
  zapStun: 2.2,
  numb: 0.75,
  venomTime: 3,
  cloudTime: 3.4,
  /** Turning by this many radians throws off a leech. */
  shakeOff: 5.5,
  leechTime: 6,
  leechDrain: 5,
} as const;
