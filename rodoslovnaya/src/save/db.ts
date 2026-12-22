import { EDITOR } from '../config/editor';
import { OCEAN, PRESSURE } from '../config/ocean';
import { clamp } from '../core/math';
import { defaultGenome, sanitizeGenome } from '../genome/genome';
import type { Form, Genome } from '../genome/types';
import type { OceanSave } from '../stages/ocean/sim';
import type { Lineage } from '../stages/stage';

const DB = 'rodoslovnaya', STORE = 'saves', KEY = 'game', OLD_KEY = 'editor';
export const SAVE_VERSION = 2;

/** A visit to the nest that is not finished yet. */
export interface EditorVisit {
  genome: Genome;
  form: Form;
}

export interface GameSave {
  version: number;
  place: 'editor' | 'ocean';
  lineage: Lineage;
  /** Null until the fish leaves the nest for the first time. */
  ocean: OceanSave | null;
  visit: EditorVisit | null;
}

export const newGame = (genome: Genome = defaultGenome()): GameSave => ({
  version: SAVE_VERSION, place: 'editor', lineage: { genome, generation: 1, dna: EDITOR.startDna }, ocean: null, visit: null,
});

const num = (v: unknown, min: number, max: number, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(v, min, max) : fallback;

/** Turns whatever was stored, even something damaged or old, into a valid save. */
export function sanitizeSave(raw: unknown): GameSave | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<GameSave> & { genome?: unknown };
  // Version 1 knew only the editor: the creature is kept, the game starts from the nest.
  if (r.version === 1) return newGame(sanitizeGenome(r.genome));
  if (r.version !== SAVE_VERSION || !r.lineage) return null;
  const save = newGame(sanitizeGenome(r.lineage.genome));
  save.lineage.generation = Math.floor(num(r.lineage.generation, 1, 1e6, 1));
  save.lineage.dna = Math.floor(num(r.lineage.dna, 0, 1e9, 0));
  if (r.ocean && typeof r.ocean === 'object') {
    const o = r.ocean, m = OCEAN.half - 8, q = (o.predator ?? {}) as Partial<OceanSave['predator']>;
    save.ocean = {
      x: num(o.x, -m, m, OCEAN.nest.x), y: num(o.y, -OCEAN.maxDepth, -1, -14), z: num(o.z, -m, m, OCEAN.nest.z), heading: num(o.heading, -1e4, 1e4, 0),
      health: num(o.health, 1, 1e4, 60), limit: num(o.limit, PRESSURE.startLimit, OCEAN.maxDepth, PRESSURE.startLimit),
      near: num(o.near, 0, PRESSURE.adaptTime, 0), time: num(o.time, 0, 1e9, 0),
      eaten: (Array.isArray(o.eaten) ? o.eaten : []).filter((e) => Array.isArray(e) && typeof e[0] === 'string' && Number.isFinite(e[1])),
      predator: { x: num(q.x, -m, m, 70), y: num(q.y, -OCEAN.maxDepth, -2, -20), z: num(q.z, -m, m, -105), health: num(q.health, 0, 1e4, 90) },
    };
  }
  if (r.visit && typeof r.visit === 'object') save.visit = { genome: sanitizeGenome(r.visit.genome), form: r.visit.form === 'land' ? 'land' : 'water' };
  save.place = r.place === 'ocean' && save.ocean ? 'ocean' : 'editor';
  return save;
}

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

/** Storage can be closed for the page; the game then simply works without saves. */
export async function saveGame(s: GameSave): Promise<void> {
  try { await run('readwrite', (st) => st.put(s, KEY)); } catch { /* no storage */ }
}

export async function loadGame(): Promise<GameSave | null> {
  try {
    return sanitizeSave(await run('readonly', (st) => st.get(KEY))) ?? sanitizeSave(await run('readonly', (st) => st.get(OLD_KEY)));
  } catch {
    return null;
  }
}
