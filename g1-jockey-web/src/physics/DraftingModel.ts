import type { RaceConfig } from '../config/RaceConfig';

/**
 * Slipstream behind a horse (spec §4: DraftingModel). Returns the fractional
 * metabolic saving for a follower with the given clear gap to a horse
 * directly ahead (same path), scaling with speed² (air resistance).
 */
export function draftingSaving(clearAhead: number, speed: number, cfg: RaceConfig): number {
  if (!Number.isFinite(clearAhead) || clearAhead < 0 || clearAhead > cfg.draftRange) return 0;
  const closeness = 1 - clearAhead / cfg.draftRange;
  const speedFactor = Math.min(1, (speed / 16) ** 2);
  return cfg.draftMax * closeness * speedFactor;
}
