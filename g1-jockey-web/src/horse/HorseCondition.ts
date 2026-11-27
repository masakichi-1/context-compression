import type { RandomGenerator } from '../core/RandomGenerator';

/** Weekly condition & fatigue (spec §11 コンディション). */
export function weeklyRecovery(fatigue: number, condition: number, rng: RandomGenerator): { fatigue: number; condition: number } {
  const f = Math.max(0, fatigue - 0.18);
  // Condition drifts around normal, pulled down while tired.
  const target = 0.5 - 0.3 * f;
  const c = condition + 0.35 * (target - condition) + rng.gaussian(0, 0.06);
  return { fatigue: f, condition: Math.min(1, Math.max(0, c)) };
}

/** Fatigue added by running a race of the given distance. */
export function raceFatigue(distance: number): number {
  return Math.min(0.8, 0.35 + (distance - 1200) / 6000);
}

/** Trainers do not run a horse above this fatigue. */
export const MAX_FATIGUE_TO_RACE = 0.45;
