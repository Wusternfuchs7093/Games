import { CLAY, GLOWS } from '../../config/skin';
import type { PartKind } from '../../config/parts';
import { centreSpine, makePart } from '../../genome/genome';
import type { Genome, Vertebra } from '../../genome/types';

export type Habit = 'grazer' | 'hunter' | 'spiky';
export interface Species { id: string; name: string; habit: Habit; genome: Genome }

type Row = [r: number, flat?: number, y?: number];
function body(seed: number, gap: number, rows: Row[], base: number, accent: number, pattern: Genome['skin']['pattern'], parts: [PartKind, number?, number?, number?][]): Genome {
  const spine: Vertebra[] = rows.map(([r, flat = 1.1, y = 0], i) => ({ z: -i * gap, y, r, flat }));
  centreSpine(spine);
  const g: Genome = { version: 1, seed, spine, parts: [], skin: { base: CLAY[base]!, accent: CLAY[accent]!, glow: GLOWS[seed % GLOWS.length]!, pattern, glowPower: 0.7 } };
  for (const [kind, t, a, size] of parts) {
    const p = makePart(g, kind, t, a);
    p.size = size ?? 1;
    g.parts.push(p);
  }
  return g;
}

/** Neighbours of the player. All bodies come from the same generator as the player's own. */
export const SPECIES: readonly Species[] = [
  { id: 'bun', name: 'Пышка', habit: 'grazer', genome: body(31, 0.24, [[0.24, 1.3], [0.4, 1.3], [0.42, 1.3], [0.26, 1.2]], 8, 9, 'spots', [['herbivoreMouth']]) },
  { id: 'bean', name: 'Боб', habit: 'grazer', genome: body(32, 0.3, [[0.2], [0.3], [0.31], [0.27], [0.15]], 3, 2, 'stripes', [['herbivoreMouth'], ['flagellum']]) },
  { id: 'drop', name: 'Капелька', habit: 'grazer', genome: body(33, 0.26, [[0.36, 1.05], [0.38, 1.05], [0.22], [0.1]], 5, 9, 'belly', [['simpleMouth'], ['bigEyes', 0.12, 0.95, 0.9]]) },
  { id: 'burr', name: 'Репейник', habit: 'spiky', genome: body(34, 0.22, [[0.28, 1.1], [0.42, 1.1], [0.42, 1.1], [0.27, 1.1]], 4, 2, 'plain', [['simpleMouth'], ['spikes', 0.3, 1.3, 1], ['spikes', 0.6, 1.4, 1.1], ['spikes', 0.85, 1.2, 0.9]]) },
  { id: 'snap', name: 'Хват', habit: 'hunter', genome: body(35, 0.32, [[0.3, 1.15], [0.36, 1.1], [0.28], [0.2], [0.11]], 1, 11, 'stripes', [['predatorJaw', 0.03, Math.PI, 1.3], ['flagellum']]) },
  { id: 'gulp', name: 'Глот', habit: 'hunter', genome: body(36, 0.27, [[0.36, 1.35], [0.45, 1.35], [0.36, 1.25], [0.18, 1.1]], 7, 1, 'rings', [['predatorJaw', 0.03, Math.PI, 1.5], ['bigEyes', 0.16, 0.8, 0.85], ['spikes', 0.7, 1.4, 0.9]]) },
];
