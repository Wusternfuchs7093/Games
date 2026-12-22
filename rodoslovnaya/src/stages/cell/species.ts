import { CLAY, GLOWS } from '../../config/skin';
import type { PartKind } from '../../config/parts';
import { centreSpine, makePart } from '../../genome/genome';
import type { Genome, Vertebra } from '../../genome/types';
import { armsOf, type Arms } from './arms';

/**
 * grazer eats algae and flees; hunter circles and lunges; zapper comes close and discharges; leech clings on and drinks.
 */
export type Habit = 'grazer' | 'hunter' | 'zapper' | 'leech';
export interface Species {
  id: string;
  name: string;
  habit: Habit;
  /** Size class of the player from which this kind appears. */
  from: number;
  genome: Genome;
  arms: Arms;
}

type Row = [r: number, flat?: number, y?: number];
type PartRow = [kind: PartKind, t?: number, a?: number, size?: number];
function make(id: string, name: string, habit: Habit, from: number, seed: number, gap: number, rows: Row[], base: number, accent: number, pattern: Genome['skin']['pattern'], parts: PartRow[]): Species {
  const spine: Vertebra[] = rows.map(([r, flat = 1.1, y = 0], i) => ({ z: -i * gap, y, r, flat }));
  centreSpine(spine);
  const genome: Genome = { version: 1, seed, spine, parts: [], skin: { base: CLAY[base]!, accent: CLAY[accent]!, glow: GLOWS[seed % GLOWS.length]!, pattern, glowPower: 0.7 } };
  for (const [kind, t, a, size] of parts) {
    const p = makePart(genome, kind, t, a);
    p.size = size ?? 1;
    genome.parts.push(p);
  }
  return { id, name, habit, from, genome, arms: armsOf(genome) };
}

/** Neighbours of the player. All bodies come from the same generator as the player's own, and so do their weapons. */
export const SPECIES: readonly Species[] = [
  make('bun', 'Пышка', 'grazer', 0, 31, 0.24, [[0.24, 1.3], [0.4, 1.3], [0.42, 1.3], [0.26, 1.2]], 8, 9, 'spots', [['herbivoreMouth']]),
  make('drop', 'Капелька', 'grazer', 0, 33, 0.26, [[0.36, 1.05], [0.38, 1.05], [0.22], [0.1]], 5, 9, 'belly', [['simpleMouth'], ['bigEyes', 0.12, 0.95, 0.9]]),
  make('squirt', 'Пшик', 'grazer', 0, 32, 0.3, [[0.2], [0.3], [0.31], [0.27], [0.15]], 3, 2, 'stripes', [['herbivoreMouth'], ['jet', 0.78, 1.75, 1.2]]),
  make('burr', 'Репейник', 'grazer', 0, 34, 0.22, [[0.28, 1.1], [0.42, 1.1], [0.42, 1.1], [0.27, 1.1]], 4, 2, 'plain', [['simpleMouth'], ['spikes', 0.5, 1.4, 1.2], ['spikes', 0.86, 1.1, 1.1], ['spikes', 0.95, 0, 1]]),
  make('snap', 'Хват', 'hunter', 0, 35, 0.32, [[0.3, 1.15], [0.36, 1.1], [0.28], [0.2], [0.11]], 1, 11, 'stripes', [['predatorJaw', 0.03, Math.PI, 1.3], ['flagellum']]),
  make('lamp', 'Фонарик', 'grazer', 1, 37, 0.25, [[0.22, 1.2], [0.37, 1.2], [0.36, 1.2], [0.2, 1.1]], 6, 5, 'spots', [['herbivoreMouth'], ['lightPattern'], ['flagellum']]),
  make('reek', 'Вонючка', 'grazer', 1, 38, 0.23, [[0.26, 1.2], [0.36, 1.25], [0.43, 1.25], [0.33, 1.2]], 3, 7, 'rings', [['simpleMouth'], ['poison', 0.68, 0.85, 1.3]]),
  make('spark', 'Искра', 'zapper', 1, 39, 0.27, [[0.27, 1.15], [0.36, 1.15], [0.32, 1.1], [0.17]], 6, 2, 'stripes', [['simpleMouth'], ['electro', 0.42, 0.75, 1.3], ['flagellum']]),
  make('gulp', 'Глот', 'hunter', 1, 36, 0.27, [[0.36, 1.35], [0.45, 1.35], [0.36, 1.25], [0.18, 1.1]], 7, 1, 'rings', [['predatorJaw', 0.03, Math.PI, 1.5], ['spikes', 0.86, 1, 0.9]]),
  make('slug', 'Лекарь', 'grazer', 2, 40, 0.28, [[0.24, 1.3], [0.33, 1.4], [0.33, 1.4], [0.27, 1.3], [0.16, 1.2]], 9, 4, 'belly', [['herbivoreMouth'], ['healingSlime'], ['whiskers', 0.08, 1.7, 1.2]]),
  make('chest', 'Сундук', 'grazer', 2, 41, 0.26, [[0.28, 1.25], [0.42, 1.3], [0.42, 1.3], [0.28, 1.2]], 10, 2, 'plain', [['simpleMouth'], ['shell', undefined, undefined, 1.2]]),
  make('leech', 'Прилипала', 'leech', 2, 42, 0.3, [[0.24], [0.26], [0.25], [0.2], [0.12]], 0, 11, 'rings', [['simpleMouth'], ['sucker', 0.1, 1.5, 1.4], ['flagellum']]),
  make('shade', 'Призрак', 'hunter', 3, 43, 0.31, [[0.28, 1.2], [0.38, 1.2], [0.32, 1.1], [0.22], [0.12]], 7, 6, 'spots', [['predatorJaw', 0.03, Math.PI, 1.3], ['chameleon'], ['flagellum']]),
  make('boss', 'Гроза', 'hunter', 3, 44, 0.3, [[0.34, 1.2], [0.46, 1.2], [0.4, 1.15], [0.28], [0.15]], 11, 1, 'stripes', [['predatorJaw', 0.03, Math.PI, 1.5], ['spikes', 0.55, 1.35, 1.2], ['jet', 0.82, 1.7, 1.2]]),
];

/** The first kind that wears this part, to tell the player where to look for it. */
export const ownerOf = (kind: PartKind): Species | undefined => SPECIES.find((s) => s.genome.parts.some((p) => p.kind === kind));
