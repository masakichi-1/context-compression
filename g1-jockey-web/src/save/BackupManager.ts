import type { SaveRecord } from './SaveSchema';

/** Names of the IndexedDB object stores. */
export const STORE_SAVES = 'saves';
export const STORE_BACKUPS = 'backups';

/**
 * Backups (spec §15 バックアップ): before a slot is overwritten, its current
 * (good) record is copied to the backup store in the SAME transaction, so a
 * crash leaves either the old save or the new one — never neither.
 */
export function writeWithBackup(tx: IDBTransaction, next: SaveRecord): void {
  const saves = tx.objectStore(STORE_SAVES);
  const backups = tx.objectStore(STORE_BACKUPS);
  const req = saves.get(next.slot);
  req.onsuccess = () => {
    const prev = req.result as SaveRecord | undefined;
    if (prev) backups.put(prev);
    saves.put(next);
  };
}
