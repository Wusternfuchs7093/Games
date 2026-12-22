/** Limits of a body. Units are metres. */
export const BODY = {
  minVertebrae: 4,
  maxVertebrae: 8,
  /** Distance along the body between neighbouring vertebrae. */
  minGap: 0.2,
  maxGap: 0.75,
  /** Height offset from the middle line. */
  maxLift: 0.7,
  /** Highest slope between neighbours, as rise over run. */
  maxSlope: 1.1,
  minRadius: 0.1,
  maxRadius: 0.62,
  /** Width divided by height of the cross-section. */
  minFlat: 0.55,
  maxFlat: 1.7,
  /** Depth of clay dents as a share of the radius. */
  dent: 0.055,
} as const;

/** Triangle budgets of one creature. */
export const MESH = {
  nearTriangles: 6000,
  farTriangles: 800,
  spineBones: 10,
  tailBones: 3,
} as const;

export const SWIM = {
  /** Waves per second at rest and per (body lengths per second) of speed. */
  idleFrequency: 0.35,
  frequencyPerSpeed: 0.75,
  maxFrequency: 3.2,
  /** Phase shift from nose to tail, radians. */
  phaseSpan: 4.3,
  /** Turn of the tail segment, radians. */
  idleAmplitude: 0.17,
  amplitude: 0.56,
  /** How far the body bends into a turn, radians over the whole spine. */
  turnBend: 1.25,
} as const;

export const WALK = {
  /** Share of a step cycle a foot stays on the ground. */
  dutyFactor: 0.62,
  /** Feet are lifted by this share of the leg length. */
  lift: 0.24,
  /** Full leg length divided by the hip-to-foot distance at rest. */
  slack: 1.2,
  /** Used share of the reachable stride. */
  strideUse: 0.72,
  minFrequency: 0.8,
  maxFrequency: 3.4,
  /** Smallest gap between belly and ground when standing on legs. */
  bellyClearance: 0.14,
  /** Distance from home at which an idle foot steps back. */
  settleDistance: 0.05,
  crawlAmplitude: 0.5,
  crawlFrequency: 0.55,
} as const;
