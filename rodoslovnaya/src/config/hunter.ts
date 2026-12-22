import type { Genome, PartGene } from '../genome/types';

const part = (uid: number, kind: PartGene['kind'], t: number, a: number, size: number, more: Partial<PartGene> = {}): PartGene =>
  ({ uid, kind, level: 2, t, a, size, tilt: 0, width: 1, ...more });

/** Body of the first predator, made by the same generator as the player. */
export const HUNTER: Genome = {
  version: 1,
  seed: 4242,
  spine: [
    { z: 1.35, y: 0.05, r: 0.36, flat: 1.15 }, { z: 0.95, y: 0.1, r: 0.46, flat: 1.1 }, { z: 0.5, y: 0.1, r: 0.44, flat: 0.95 },
    { z: 0.05, y: 0.06, r: 0.36, flat: 0.85 }, { z: -0.4, y: 0.02, r: 0.27, flat: 0.8 }, { z: -0.85, y: 0, r: 0.18, flat: 0.8 },
    { z: -1.25, y: 0, r: 0.11, flat: 0.8 },
  ],
  parts: [
    part(1, 'predatorJaw', 0.03, Math.PI, 1.6, { level: 3 }), part(2, 'bigEyes', 0.15, 0.95, 0.95), part(3, 'fins', 0.42, 2, 1.4, { width: 0.8, tilt: -0.3 }),
    part(4, 'tailFin', 1, 0, 1.5, { width: 1.3 }), part(5, 'spikes', 0.45, 0, 1.3), part(6, 'spikes', 0.66, 0, 1),
  ],
  skin: { base: 0x4a3b5c, accent: 0xb8452f, glow: 0xff8a5c, pattern: 'stripes', glowPower: 0.9 },
};
