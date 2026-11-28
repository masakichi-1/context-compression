import { WORLD_VERSION, worldSlot, type WorldMode, type WorldState } from './World';

/**
 * Saved worlds (Phase 10-C) in their own IndexedDB database, one slot per mode, so that the
 * historical world and the IF world never share results. A world is tens of MB in memory; IndexedDB
 * stores it as a structured clone.
 */
const DB_NAME = 'g1-jockey-world';
const STORE = 'worlds';

export interface WorldSummary {
  slot: string;
  mode: WorldMode;
  seed: string;
  /** Last season run. */
  lastYear: number;
  savedAt: string;
}

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export class WorldStore {
  private dbp: Promise<IDBDatabase> | null = null;

  constructor(private readonly idb: IDBFactory = globalThis.indexedDB) {}

  private db(): Promise<IDBDatabase> {
    this.dbp ??= new Promise((resolve, reject) => {
      if (!this.idb) return reject(new Error('IndexedDB is not available in this browser'));
      const r = this.idb.open(DB_NAME, 1);
      r.onupgradeneeded = () => {
        if (!r.result.objectStoreNames.contains(STORE)) r.result.createObjectStore(STORE, { keyPath: 'slot' });
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    return this.dbp;
  }

  async save(state: WorldState): Promise<void> {
    const db = await this.db();
    const tx = db.transaction(STORE, 'readwrite');
    const summary: WorldSummary = { slot: worldSlot(state.mode), mode: state.mode, seed: state.seed, lastYear: state.year - 1, savedAt: new Date().toISOString() };
    tx.objectStore(STORE).put({ ...summary, state });
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('transaction aborted'));
    });
  }

  async load(mode: WorldMode): Promise<WorldState | null> {
    const db = await this.db();
    const rec = (await req(db.transaction(STORE).objectStore(STORE).get(worldSlot(mode)))) as { state?: WorldState } | undefined;
    if (!rec?.state) return null;
    if (rec.state.version !== WORLD_VERSION) throw new Error(`保存された世界の形式（${rec.state.version}）は読み込めません`);
    return rec.state;
  }

  async list(): Promise<WorldSummary[]> {
    const db = await this.db();
    const all = (await req(db.transaction(STORE).objectStore(STORE).getAll())) as (WorldSummary & { state: unknown })[];
    return all.map(({ slot, mode, seed, lastYear, savedAt }) => ({ slot, mode, seed, lastYear, savedAt }));
  }
}
