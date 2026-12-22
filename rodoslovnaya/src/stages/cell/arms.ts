import type { PartKind } from '../../config/parts';
import { angleDelta } from '../../core/math';
import { power } from '../../genome/stats';
import type { Genome } from '../../genome/types';

/** One bunch of spikes: where it points, seen from above, 0 is the nose. Null sits on the back and covers all sides a little. */
export interface Spike { at: number | null; power: number }

/** Everything a cell can fight with. The same rules serve the player and all neighbours. */
export interface Arms {
  spikes: Spike[];
  jet: number;
  electro: number;
  poison: number;
  sucker: number;
  shell: number;
  hide: number;
  slime: number;
  light: number;
  whiskers: number;
}

export function armsOf(g: Genome): Arms {
  const sum = (k: PartKind) => g.parts.filter((p) => p.kind === k).reduce((s, p) => s + power(p), 0);
  const spikes: Spike[] = [], top = g.spine[0]!.z, len = top - g.spine[g.spine.length - 1]!.z;
  for (const p of g.parts) {
    if (p.kind !== 'spikes') continue;
    const z = top - p.t * len, v = g.spine.reduce((a, b) => (Math.abs(b.z - z) < Math.abs(a.z - z) ? b : a));
    const x = Math.sin(p.a) * v.r * v.flat, w = power(p) * (0.7 + 0.3 * p.size);
    if (Math.hypot(x, z) < 0.12) spikes.push({ at: null, power: w * 0.6 });
    else if (x < 0.05) spikes.push({ at: z > 0 ? 0 : Math.PI, power: w });
    else for (const side of [1, -1]) spikes.push({ at: Math.atan2(x * side, z), power: w });
  }
  return {
    spikes, jet: sum('jet'), electro: sum('electro'), poison: sum('poison'), sucker: sum('sucker'), shell: sum('shell'),
    hide: sum('chameleon'), slime: sum('healingSlime'), light: sum('lightPattern'), whiskers: sum('whiskers'),
  };
}

/** Half of the angle that one bunch of spikes covers. */
export const SPIKE_REACH = 0.72;

/** Strength of the spikes that meet something at this angle from the nose. */
export function spikesAt(a: Arms, angle: number): number {
  return a.spikes.reduce((m, s) => Math.max(m, s.at === null || Math.abs(angleDelta(s.at, angle)) < SPIKE_REACH ? s.power : 0), 0);
}
