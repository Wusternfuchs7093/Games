import { sanitizeGenome } from '../genome/genome';
import type { Form, Genome } from '../genome/types';

const DB = 'rodoslovnaya', STORE = 'saves', KEY = 'editor';
export const SAVE_VERSION = 1;

/** What the stand-alone editor remembers. */
export interface EditorSave {
  version: number;
  genome: Genome;
  baseline: Genome;
  generation: number;
  form: Form;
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
export async function saveEditor(s: EditorSave): Promise<void> {
  try { await run('readwrite', (st) => st.put(s, KEY)); } catch { /* no storage */ }
}

export async function loadEditor(): Promise<EditorSave | null> {
  try {
    const raw = (await run('readonly', (st) => st.get(KEY))) as Partial<EditorSave> | undefined;
    if (!raw || raw.version !== SAVE_VERSION) return null;
    return {
      version: SAVE_VERSION,
      genome: sanitizeGenome(raw.genome),
      baseline: sanitizeGenome(raw.baseline),
      generation: Math.max(1, Math.floor(Number(raw.generation) || 1)),
      form: raw.form === 'land' ? 'land' : 'water',
    };
  } catch {
    return null;
  }
}
