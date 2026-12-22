import { FOOD, OCEAN, type FoodKind } from '../../config/ocean';
import { hash3, Rng } from '../../core/rng';
import { CELL, floorAt, kelpAt, kelpHeight, solidAt } from './terrain';

export interface Food {
  id: string;
  kind: FoodKind;
  /** Home place. */
  hx: number; hy: number; hz: number;
  /** Place now; only fish and plankton move. */
  x: number; y: number; z: number;
  heading: number;
  /** Individual shift of all rhythms. */
  phase: number;
  /** 0..1, how scared a fish is. */
  fear: number;
  /** Grows while the food is being sucked in. */
  pull: number;
}

const SEED = 57;
const cells = new Map<string, Food[]>();

/** Everything edible that belongs to one map cell. The same cell always holds the same food. */
export function foodOf(cx: number, cz: number): Food[] {
  const key = `${cx},${cz}`;
  const known = cells.get(key);
  if (known) return known;
  const list: Food[] = [];
  cells.set(key, list);
  if (Math.abs((cx + 0.5) * CELL) > OCEAN.half - 20 || Math.abs((cz + 0.5) * CELL) > OCEAN.half - 20) return list;
  const r = new Rng(Math.floor(hash3(cx, 3, cz, SEED) * 2 ** 31));
  const put = (kind: FoodKind, x: number, y: number, z: number) => {
    if (y > -1 || solidAt(x, y, z) < 0.25) return;
    list.push({ id: `${key}:${list.length}`, kind, hx: x, hy: y, hz: z, x, y, z, heading: r.range(0, 6.28), phase: r.range(0, 100), fear: 0, pull: 0 });
  };
  const at = () => [(cx + r.range(0.1, 0.9)) * CELL, (cz + r.range(0.1, 0.9)) * CELL] as const;
  const middle = -floorAt((cx + 0.5) * CELL, (cz + 0.5) * CELL);

  // Berries grow in patches on the sea bed and along the kelp.
  const patches = middle < 34 ? 3 : middle < 66 ? 2 : 0;
  for (let i = 0; i < patches; i++) {
    const [x, z] = at();
    for (let k = r.int(3, 5); k > 0; k--) {
      const px = x + r.range(-2.2, 2.2), pz = z + r.range(-2.2, 2.2), f = floorAt(px, pz);
      put('berry', px, f + (kelpAt(px, pz) > 0 ? r.range(1, kelpHeight(f) * 0.8) : 0.75), pz);
    }
  }
  // Clouds of plankton hang in open water.
  for (let i = middle < 80 ? 2 : 1; i > 0; i--) {
    const [x, z] = at(), f = -floorAt(x, z), y = -r.range(3, Math.max(4, Math.min(f - 3, 62)));
    for (let k = r.int(6, 10); k > 0; k--) put('plankton', x + r.range(-2, 2), y + r.range(-1.4, 1.4), z + r.range(-2, 2));
  }
  // Schools of small fish.
  if (r.chance(middle < 75 ? 0.75 : 0.3)) {
    const [x, z] = at(), f = -floorAt(x, z), y = -r.range(3, Math.max(4, f - 3));
    for (let k = r.int(4, 7); k > 0; k--) put('fish', x + r.range(-1.8, 1.8), y + r.range(-1, 1), z + r.range(-1.8, 1.8));
  }
  // Rare crystals reward a dive.
  const gems = middle > 70 ? 3 : middle > 34 ? 1 : r.chance(0.2) ? 1 : 0;
  for (let i = 0; i < gems; i++) {
    const [x, z] = at();
    put('crystal', x, floorAt(x, z) + 0.9, z);
  }
  return list;
}

/** Food of the cells around a place. */
export function foodAround(x: number, z: number, reach: number): Food[] {
  const out: Food[] = [];
  for (let i = Math.floor((x - reach) / CELL); i <= Math.floor((x + reach) / CELL); i++) {
    for (let j = Math.floor((z - reach) / CELL); j <= Math.floor((z + reach) / CELL); j++) out.push(...foodOf(i, j));
  }
  return out;
}

export const respawnOf = (kind: FoodKind): number => FOOD[kind].respawn;
