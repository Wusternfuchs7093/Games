/** Balance of the ocean stage. Metres, seconds; depth is positive downwards, `y` is negative under water. */
export const OCEAN = {
  half: 300,
  maxDepth: 120,
  layers: [
    { id: 'light', from: 0 },
    { id: 'twilight', from: 30 },
    { id: 'dark', from: 70 },
  ],
  nest: { x: 0, z: -205 },
  /** Radius in which the nest can be entered and heals. */
  nestRadius: 7,
} as const;

export const PRESSURE = {
  startLimit: 30,
  step: 20,
  /** Time near the limit that teaches the next generation. */
  adaptTime: 60,
  /** How close to the limit counts as near. */
  band: 8,
  damage: 3,
} as const;

export const SWIMMER = {
  /** Vertical speed as a share of the full speed. */
  climb: 0.75,
  acceleration: 2.6,
  verticalAcceleration: 3.4,
  dashSpeed: 2.5,
  dashTime: 0.5,
  dashCost: 25,
  stamina: 100,
  staminaRegen: 16,
  staminaDelay: 0.7,
  regen: 1.6,
  regenDelay: 6,
  biteReach: 2.3,
  biteCooldown: 0.55,
  /** Food this close to the mouth is eaten without a button. */
  mouthReach: 0.6,
  /** Small food nearby is sucked in, so a thumb does not have to be exact. */
  suction: 1.9,
  suctionSpeed: 4.5,
  gravity: 13,
  deathLoss: 0.1,
  radius: 0.45,
} as const;

export const CURRENT = { radius: 7, speed: 7.5 } as const;

export type FoodKind = 'berry' | 'plankton' | 'fish' | 'crystal';
export const FOOD: Record<FoodKind, { dna: number; heal: number; respawn: number; meat: boolean }> = {
  berry: { dna: 2, heal: 5, respawn: 70, meat: false },
  plankton: { dna: 1, heal: 3, respawn: 50, meat: true },
  fish: { dna: 5, heal: 10, respawn: 60, meat: true },
  crystal: { dna: 18, heal: 0, respawn: 240, meat: false },
};
/** Gain from plants and from meat for every mouth. */
export const DIET = {
  simpleMouth: { plant: 1, meat: 1 },
  herbivoreMouth: { plant: 1.3, meat: 0.5 },
  predatorJaw: { plant: 0.5, meat: 1.3 },
  none: { plant: 0.5, meat: 0.5 },
} as const;

export const PREDATOR = {
  seed: 4242,
  size: 2.3,
  home: { x: 70, z: -105 },
  roam: 42,
  health: 90,
  speed: 3.4,
  chaseSpeed: 6.2,
  turn: 1.7,
  /** Distance at which a usual creature is noticed. */
  notice: 24,
  /** Seconds of watching before the chase. */
  alertTime: 1.1,
  giveUp: 40,
  chaseTime: 16,
  strikeRange: 6.5,
  /** Warning before the strike. */
  warn: 0.6,
  strikeSpeed: 15,
  strikeTime: 0.55,
  biteRange: 2.6,
  damage: 24,
  rest: 2.2,
  fleeAt: 0.35,
  fleeTime: 14,
  /** DNA for driving it away. */
  reward: 40,
  regen: 3,
} as const;

export const CAMERA = {
  distance: 6.2,
  height: 0.9,
  /** Free space kept between the camera and any rock. */
  margin: 0.55,
  minDistance: 1.1,
  neutralPitch: 0.16,
} as const;
