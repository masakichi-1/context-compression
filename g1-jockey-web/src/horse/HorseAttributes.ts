import type { Surface } from '../core/Types';

/** Ability scale used everywhere in data: 0..100. */
export type Ability = number;

/** Physical/mental abilities (spec §4-2). */
export interface HorseAbilities {
  /** スピード */
  speed: Ability;
  /** 加速力 */
  acceleration: Ability;
  /** 持久力 */
  endurance: Ability;
  /** 瞬発力 */
  burst: Ability;
  /** パワー */
  power: Ability;
  /** 根性 (used from Phase 2/3: duels) */
  guts: Ability;
  /** 操縦性 */
  handling: Ability;
  /** バランス */
  balance: Ability;
  /** 気性: 0 = 折り合いがつきやすい, 100 = 非常に掛かりやすい (used from Phase 2) */
  temperament: Ability;
  /** ピッチ適性 */
  pitchAptitude: Ability;
  /** ストライド適性 */
  strideAptitude: Ability;
  /** 疲労耐性 (spec §11) */
  fatigueResistance: Ability;
}

export type RunningStyle = 'front' | 'stalker' | 'midpack' | 'closer';

export interface HorseAptitudes {
  surface: Record<Surface, Ability>;
  /** 道悪適性 */
  heavyGoing: Ability;
  /** Preferred distance range in metres (informational in Phase 1; physics derives distance aptitude from endurance/speed). */
  distance: { min: number; max: number };
  runningStyle: RunningStyle;
}

export function normalizeAbility(v: Ability): number {
  if (!Number.isFinite(v)) throw new Error(`Ability must be finite (got ${v})`);
  return Math.min(1, Math.max(0, v / 100));
}
