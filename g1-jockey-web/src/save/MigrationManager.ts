import { CAREER_VERSION } from '../career/CareerWorld';

/** One step: upgrades a raw save from version `from` to `from + 1`. */
type Migration = (raw: Record<string, unknown>) => Record<string, unknown>;

/**
 * Save format migrations (spec §15). Saves carry a version; loading applies
 * every step from the stored version up to the current one, in order.
 * v0 → v1: early saves had no home stable (所属厩舎) or `version` field.
 */
export const MIGRATIONS: Record<number, Migration> = {
  0: (raw) => {
    const trainers = (raw.trainers as { id: string }[] | undefined) ?? [];
    const home = trainers[0]?.id ?? 'tr-1';
    const trust = (raw.trust as { trainers: Record<string, number>; owners: Record<string, number> } | undefined) ?? { trainers: {}, owners: {} };
    return { ...raw, version: 1, homeTrainerId: raw.homeTrainerId ?? home, trust: { ...trust, trainers: { ...trust.trainers, [home]: Math.max(60, trust.trainers[home] ?? 0) } } };
  },
};

export class MigrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MigrationError';
  }
}

export function migrate(raw: Record<string, unknown>, target = CAREER_VERSION): Record<string, unknown> {
  let v = typeof raw.version === 'number' ? raw.version : 0;
  if (v > target) throw new MigrationError(`Save version ${v} is newer than this game (${target}); please update the game.`);
  let out = raw;
  while (v < target) {
    const step = MIGRATIONS[v];
    if (!step) throw new MigrationError(`No migration from save version ${v}`);
    out = step(out);
    v++;
    out.version = v;
  }
  return out;
}
