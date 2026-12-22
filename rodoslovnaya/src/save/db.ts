import { EDITOR } from '../config/editor';
import { OCEAN, PRESSURE } from '../config/ocean';
import { PART_LIST, PARTS, type PartKind } from '../config/parts';
import { clamp } from '../core/math';
import { sanitizeGenome } from '../genome/genome';
import { newLineage } from '../genome/start';
import type { Genome } from '../genome/types';
import type { CellSave } from '../stages/cell/sim';
import type { OceanSave } from '../stages/ocean/sim';
import type { Diet, Lineage, PlayableStage } from '../stages/stage';
import { cloudGet, cloudSet, syncCloud } from './cloud';

const DB = 'rodoslovnaya', STORE = 'saves';
export const SAVE_VERSION = 3;
export const SLOTS = [0, 1, 2] as const;

export interface GameSave {
  version: number;
  /** Milliseconds of the last write; the newer copy wins. */
  updated: number;
  stage: PlayableStage;
  /** Inside the editor or out in the water. */
  place: 'editor' | 'stage';
  lineage: Lineage;
  cell: CellSave | null;
  /** Null until the fish leaves the nest for the first time. */
  ocean: OceanSave | null;
  /** Body from an editor visit that is not finished yet. */
  visit: Genome | null;
  /** The kin at the start of every stage, to play it again. */
  starts: Partial<Record<PlayableStage, Lineage>>;
  /** Last body of every stage, so that the developer panel can jump between them. */
  bodies: Partial<Record<PlayableStage, Genome>>;
}
export type Slots = (GameSave | null)[];

export const newGame = (lineage: Lineage = newLineage()): GameSave => ({
  version: SAVE_VERSION, updated: Date.now(), stage: 'cell', place: 'stage', lineage, cell: null, ocean: null, visit: null, starts: { cell: structuredClone(lineage) }, bodies: {},
});

const num = (v: unknown, min: number, max: number, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(v, min, max) : fallback;

function sanitizeLineage(raw: unknown): Lineage {
  const r = (raw ?? {}) as Partial<Lineage>, diet: Diet = r.diet === 'meat' || r.diet === 'plant' ? r.diet : 'both';
  const l = newLineage(diet, typeof r.name === 'string' ? r.name.slice(0, 18) : '');
  l.genome = sanitizeGenome(r.genome);
  l.generation = Math.floor(num(r.generation, 1, 1e6, 1));
  l.dna = Math.floor(num(r.dna, 0, 1e9, 0));
  const known = (Array.isArray(r.unlocked) ? r.unlocked : []).filter((k): k is PartKind => typeof k === 'string' && Object.hasOwn(PARTS, k));
  l.unlocked = [...new Set([...known, ...l.genome.parts.map((p) => p.kind), ...l.unlocked])];
  const d = (r.deeds ?? {}) as Partial<Lineage['deeds']>;
  for (const k of ['plants', 'meat', 'wins'] as const) l.deeds[k] = Math.floor(num(d[k], 0, 1e9, 0));
  return l;
}

function sanitizeOcean(raw: unknown): OceanSave | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Partial<OceanSave>, m = OCEAN.half - 8, q = (o.predator ?? {}) as Partial<OceanSave['predator']>;
  return {
    x: num(o.x, -m, m, OCEAN.nest.x), y: num(o.y, -OCEAN.maxDepth, -1, -14), z: num(o.z, -m, m, OCEAN.nest.z), heading: num(o.heading, -1e4, 1e4, 0),
    health: num(o.health, 1, 1e4, 60), limit: num(o.limit, PRESSURE.startLimit, OCEAN.maxDepth, PRESSURE.startLimit),
    near: num(o.near, 0, PRESSURE.adaptTime, 0), time: num(o.time, 0, 1e9, 0),
    eaten: (Array.isArray(o.eaten) ? o.eaten : []).filter((e) => Array.isArray(e) && typeof e[0] === 'string' && Number.isFinite(e[1])),
    predator: { x: num(q.x, -m, m, 70), y: num(q.y, -OCEAN.maxDepth, -2, -20), z: num(q.z, -m, m, -105), health: num(q.health, 0, 1e4, 90) },
  };
}

function sanitizeCell(raw: unknown): CellSave | null {
  if (!raw || typeof raw !== 'object') return null;
  const c = raw as Partial<CellSave>;
  return {
    x: num(c.x, -1e6, 1e6, 0), z: num(c.z, -1e6, 1e6, 0), heading: num(c.heading, -1e5, 1e5, 0), health: num(c.health, 1, 1e4, 60),
    progress: num(c.progress, 0, 1, 0), shards: Math.floor(num(c.shards, 0, 99, 0)), time: num(c.time, 0, 1e9, 0),
  };
}

/** Turns whatever was stored, even something damaged or old, into a valid save. */
export function sanitizeSave(raw: unknown): GameSave | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<Omit<GameSave, 'visit' | 'place'>> & { genome?: unknown; visit?: unknown; place?: string };
  if (r.version === 1 || r.version === 2) {
    // Before version 3 the game began in the ocean with all parts at hand.
    const old = r.version === 1 ? { genome: r.genome, generation: 1, dna: EDITOR.startDna } : r.lineage;
    if (!old) return null;
    const lineage = sanitizeLineage(old);
    lineage.unlocked = PART_LIST.map((p) => p.kind);
    const save = newGame(lineage), visit = r.visit as { genome?: unknown } | null | undefined;
    save.stage = 'ocean';
    save.starts = { ocean: structuredClone(lineage) };
    save.ocean = r.version === 2 ? sanitizeOcean(r.ocean) : null;
    save.place = r.place === 'ocean' && save.ocean ? 'stage' : 'editor';
    save.visit = visit?.genome ? sanitizeGenome(visit.genome) : null;
    save.updated = 1;
    return save;
  }
  if (r.version !== SAVE_VERSION || !r.lineage) return null;
  const save = newGame(sanitizeLineage(r.lineage));
  save.updated = num(r.updated, 0, 1e15, 0);
  save.stage = r.stage === 'ocean' ? 'ocean' : 'cell';
  save.cell = sanitizeCell(r.cell);
  save.ocean = sanitizeOcean(r.ocean);
  save.visit = r.visit ? sanitizeGenome(r.visit) : null;
  save.starts = {};
  for (const s of ['cell', 'ocean'] as const) {
    if (r.starts?.[s]) save.starts[s] = sanitizeLineage(r.starts[s]);
    if (r.bodies?.[s]) save.bodies[s] = sanitizeGenome(r.bodies[s]);
  }
  save.place = r.place === 'editor' || (save.stage === 'ocean' && !save.ocean) ? 'editor' : 'stage';
  return save;
}

// ---- Storage --------------------------------------------------------------------------------------

function open(): Promise<IDBDatabase> {
  return new Promise((ok, fail) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fail(r.error);
  });
}

async function run<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((ok, fail) => {
      const tx = db.transaction(STORE, mode);
      const r = work(tx.objectStore(STORE));
      tx.oncomplete = () => ok(r.result);
      tx.onerror = tx.onabort = () => fail(tx.error);
    });
  } finally {
    db.close();
  }
}

const key = (slot: number) => `slot${slot}`;

/** Storage can be closed for the page; the game then simply works without saves. A null empties the slot. */
export async function saveSlot(slot: number, s: GameSave | null): Promise<void> {
  if (s) s.updated = Date.now();
  // An empty mark with a time, so that an old copy from another device does not come back.
  const data = s ? structuredClone(s) : { version: 0, updated: Date.now() };
  cloudSet(key(slot), data);
  try { await run('readwrite', (st) => st.put(data, key(slot))); } catch { /* no storage */ }
}

const stamp = (raw: unknown): number => num((raw as { updated?: unknown } | null)?.updated, 0, 1e15, -1);

export async function loadSlots(): Promise<Slots> {
  const slots: Slots = [null, null, null];
  try {
    const raw = await Promise.all(SLOTS.map((i) => run<unknown>('readonly', (st) => st.get(key(i)))));
    raw.forEach((r, i) => { slots[i] = sanitizeSave(r); });
    if (raw.every((r) => r === undefined)) {
      // The single save of the first versions moves into the first slot.
      const old = sanitizeSave(await run('readonly', (st) => st.get('game'))) ?? sanitizeSave(await run('readonly', (st) => st.get('editor')));
      if (old) slots[0] = old;
    }
  } catch { /* no storage */ }
  return slots;
}

const read = async (i: number): Promise<unknown> => { try { return await run<unknown>('readonly', (st) => st.get(key(i))); } catch { return null; } };

/** Brings slots that are newer in the account of the player into `slots`. `newer` gets their numbers. */
export function watchCloud(slots: Slots, newer: (changed: number[]) => void): void {
  const fresh = SLOTS.filter((i) => !slots[i]);
  void syncCloud(async () => {
    // Everything is read first: an uncertain answer must not leave half of the slots changed.
    const far = await Promise.all(SLOTS.map((i) => cloudGet(key(i)))), near = await Promise.all(SLOTS.map(read));
    // From here to the end of the loop nothing waits, so the player cannot begin a game in between.
    const moves: [number, unknown][] = [];
    for (const i of SLOTS) {
      const theirs = sanitizeSave(far[i]);
      if (theirs && slots[i] && fresh.includes(i)) {
        // A new game was begun here before the old one arrived: the old one takes a free place.
        const free = SLOTS.find((k) => !slots[k] && !sanitizeSave(far[k]) && !moves.some(([m]) => m === k));
        if (free === undefined) throw new Error('no place for both games');
        moves.push([free, far[i]]);
      } else if (far[i] && stamp(far[i]) > Math.max(stamp(near[i]), slots[i]?.updated ?? -1)) moves.push([i, far[i]]);
    }
    for (const [i, raw] of moves) {
      slots[i] = sanitizeSave(raw);
      cloudSet(key(i), raw);
      run('readwrite', (st) => st.put(raw, key(i))).catch(() => { /* no storage */ });
    }
    if (moves.length) newer(moves.map(([i]) => i));
  });
}
