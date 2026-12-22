/**
 * Copy of the saves in the account of the player. Exists only when the game runs as a claude.ai page.
 * Every player writes to a private place of their own, so a shared link never mixes the saves.
 */
interface Snap { exists: boolean; data(): unknown; metadata?: { fromCache?: boolean } }
interface Doc { get(): Promise<Snap>; set(v: unknown): Promise<unknown> }
interface Db { doc(path: string): Doc }
interface User { id(): Promise<string | null> }
interface Host { use(name: string): Promise<unknown> }

const host = (globalThis as { claude?: Host }).claude;
let place: ((name: string) => Doc) | null = null;
const ready: Promise<boolean> = (async () => {
  try {
    if (typeof host?.use !== 'function') return false;
    const [db, user] = await Promise.all([host.use('db') as Promise<Db | null>, host.use('user') as Promise<User | null>]);
    const id = await user?.id();
    if (!db || !id) return false;
    place = (name) => db.doc(`data/users/${id}/${name}`);
    return true;
  } catch { return false; }
})();

/** Nothing is written before the copies have been compared once. */
let compared = false;
const waiting = new Map<string, string>();
const busy = new Set<string>();

/** One write at a time for a document; only the latest value is kept in the queue. */
async function push(name: string): Promise<void> {
  if (!compared || !place || busy.has(name)) return;
  busy.add(name);
  try {
    for (let v = waiting.get(name); v !== undefined; v = waiting.get(name)) {
      waiting.delete(name);
      await place(name).set({ json: v });
    }
  } catch { /* offline or not allowed: the copy on the device stays */ } finally { busy.delete(name); }
}

export function cloudSet(name: string, data: unknown): void {
  if (!host) return;
  waiting.set(name, JSON.stringify(data));
  void push(name);
}

/** Null when nothing is stored. Throws when the answer is not certain. */
export async function cloudGet(name: string): Promise<unknown> {
  const s = await place!(name).get();
  if (s.metadata?.fromCache) throw new Error('not confirmed by the server');
  const v = s.exists ? (s.data() as { json?: unknown }).json : undefined;
  return typeof v === 'string' ? JSON.parse(v) : null;
}

/** Compares the copies once. If that fails, this visit writes nothing to the account. */
export async function syncCloud(compare: () => Promise<void>): Promise<void> {
  if (!(await ready)) return;
  try { await compare(); } catch { return; }
  compared = true;
  for (const name of [...waiting.keys()]) void push(name);
}
