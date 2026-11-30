import type { CareerState } from '../career/CareerTypes';
import { STORE_BACKUPS, STORE_SAVES, writeWithBackup } from './BackupManager';
import { migrate } from './MigrationManager';
import { careerStateSchema, checksum, type SaveRecord } from './SaveSchema';

const DB_NAME = 'g1-jockey-web';
const DB_VERSION = 1;

/** Above this many characters of JSON the save is compressed (where the browser can: CompressionStream). */
const COMPRESS_OVER = 400_000;

const canCompress = (): boolean => typeof CompressionStream !== 'undefined' && typeof DecompressionStream !== 'undefined';

async function gzipToBase64(text: string): Promise<string> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

async function gunzipFromBase64(b64: string): Promise<string> {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).text();
}

export class SaveError extends Error {
  constructor(message: string, cause?: unknown) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'SaveError';
  }
}

export type SaveListing = SaveRecord['summary'] & { slot: string; savedAt: string };

export interface LoadResult {
  career: CareerState;
  /** True when the main record was unusable and the backup was loaded instead. */
  fromBackup: boolean;
  /** Why the main record was rejected, if it was. */
  problem?: string;
}

function promisify<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('transaction aborted'));
  });
}

/**
 * Career saves in IndexedDB (spec §15): versioned, checksummed, migrated on
 * load, with an automatic backup of the previous save. Errors are raised,
 * never swallowed.
 */
export class SaveManager {
  private dbp: Promise<IDBDatabase> | null = null;

  constructor(private readonly idb: IDBFactory = globalThis.indexedDB) {
    if (!idb) throw new SaveError('IndexedDB is not available in this browser');
  }

  private db(): Promise<IDBDatabase> {
    if (!this.dbp) {
      this.dbp = new Promise((resolve, reject) => {
        const req = this.idb.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_SAVES)) db.createObjectStore(STORE_SAVES, { keyPath: 'slot' });
          if (!db.objectStoreNames.contains(STORE_BACKUPS)) db.createObjectStore(STORE_BACKUPS, { keyPath: 'slot' });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(new SaveError('Could not open the save database', req.error));
      });
    }
    return this.dbp;
  }

  static toRecord(slot: string, career: CareerState): SaveRecord {
    const text = JSON.stringify(career);
    const p = career.jockeys.find((j) => j.id === career.playerId);
    return {
      slot,
      version: career.version,
      savedAt: new Date().toISOString(),
      checksum: checksum(text),
      career: text,
      summary: { week: career.week, wins: p?.record.wins ?? 0, rides: p?.record.rides ?? 0, playerName: p?.name ?? '' },
    };
  }

  /** The record as it is stored: a big career is compressed. */
  static async pack(rec: SaveRecord): Promise<SaveRecord> {
    if (rec.career.length < COMPRESS_OVER || !canCompress()) return rec;
    const packed = await gzipToBase64(rec.career);
    return { ...rec, career: packed, checksum: checksum(packed), encoding: 'gzip-base64' };
  }

  /** Parses, verifies and migrates a stored record. Throws with the reason if unusable. */
  static async decode(rec: SaveRecord): Promise<CareerState> {
    if (checksum(rec.career) !== rec.checksum) throw new SaveError('checksum mismatch (the save is corrupted)');
    let raw: unknown;
    try {
      const text = rec.encoding === 'gzip-base64' ? await gunzipFromBase64(rec.career) : rec.career;
      raw = JSON.parse(text);
    } catch (e) {
      throw new SaveError('the save is not valid JSON', e);
    }
    const migrated = migrate(raw as Record<string, unknown>);
    const parsed = careerStateSchema.safeParse(migrated);
    if (!parsed.success) throw new SaveError(`the save does not match the format: ${parsed.error.issues.slice(0, 3).map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
    return parsed.data;
  }

  async save(slot: string, career: CareerState): Promise<void> {
    const parsed = careerStateSchema.safeParse(career);
    if (!parsed.success) throw new SaveError(`refusing to save an invalid career: ${parsed.error.issues[0]?.path.join('.')}`);
    const record = await SaveManager.pack(SaveManager.toRecord(slot, career));
    const db = await this.db();
    const tx = db.transaction([STORE_SAVES, STORE_BACKUPS], 'readwrite');
    writeWithBackup(tx, record);
    await done(tx);
  }

  async load(slot: string): Promise<LoadResult | null> {
    const db = await this.db();
    const tx = db.transaction([STORE_SAVES, STORE_BACKUPS], 'readonly');
    const main = (await promisify(tx.objectStore(STORE_SAVES).get(slot))) as SaveRecord | undefined;
    const backup = (await promisify(tx.objectStore(STORE_BACKUPS).get(slot))) as SaveRecord | undefined;
    if (!main && !backup) return null;
    let problem: string | undefined;
    if (main) {
      try {
        return { career: await SaveManager.decode(main), fromBackup: false };
      } catch (e) {
        problem = e instanceof Error ? e.message : String(e);
      }
    }
    if (backup) {
      try {
        return { career: await SaveManager.decode(backup), fromBackup: true, ...(problem ? { problem } : {}) };
      } catch (e) {
        throw new SaveError(`save and backup are both unusable: ${problem ?? 'no main save'} / ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    throw new SaveError(`the save is unusable and there is no backup: ${problem}`);
  }

  async list(): Promise<SaveListing[]> {
    const db = await this.db();
    const tx = db.transaction(STORE_SAVES, 'readonly');
    const all = (await promisify(tx.objectStore(STORE_SAVES).getAll())) as SaveRecord[];
    return all.map((r) => ({ slot: r.slot, savedAt: r.savedAt, ...r.summary }));
  }

  async delete(slot: string): Promise<void> {
    const db = await this.db();
    const tx = db.transaction([STORE_SAVES, STORE_BACKUPS], 'readwrite');
    tx.objectStore(STORE_SAVES).delete(slot);
    tx.objectStore(STORE_BACKUPS).delete(slot);
    await done(tx);
  }

  /** Test/maintenance hook: write a raw record without checks (used to simulate corruption). */
  async putRaw(rec: SaveRecord): Promise<void> {
    const db = await this.db();
    const tx = db.transaction(STORE_SAVES, 'readwrite');
    tx.objectStore(STORE_SAVES).put(rec);
    await done(tx);
  }
}
