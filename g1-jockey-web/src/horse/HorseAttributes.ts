import type { RandomGenerator } from '../core/RandomGenerator';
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
  /** 飛越: skill over fences, 0..100 (a horse that has not been schooled has little; used in jump races only). */
  jumping?: Ability;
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

/**
 * A horse's ability as one number (Phase 10-E): 0..100, the same scale as a world horse's `rating`. The twelve
 * detailed abilities the physics reads are not authored; they are derived from this number, the running style
 * and the best distance (see abilitiesFromRating). A horse of rating 60 has its main abilities around 60.
 */
export type Rating = number;

/** The level the main abilities are centred on, for a rating (30 + rating / 2 below 100: 0 → 30, 60 → 60, 100 → 80). */
export const levelOfRating = (rating: Rating): number => 30 + 0.5 * rating;

const clampTo = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * The twelve abilities of a horse of this rating: the main ones spread around one level, shaped by the running
 * style (front-runners: speed and acceleration; closers: burst) and by distance (stayers: endurance more than
 * speed); guts, handling, temperament and the pitch/stride aptitudes are individual traits that do not depend on
 * the rating. `rng` makes the spread repeatable (seed it by the horse's id).
 */
export function abilitiesFromRating(rating: Rating, style: RunningStyle, bestDistance: number, rng: RandomGenerator): HorseAbilities {
  const lvl = levelOfRating(rating);
  const a = (off = 0, sd = 4) => Math.round(clampTo(lvl + off + rng.gaussian(0, sd), 20, 98));
  const off = { front: [3, 4, -4], stalker: [1, 1, 0], midpack: [0, 0, 2], closer: [0, -2, 6] }[style];
  const stay = (bestDistance - 1800) / 100;
  return {
    speed: a(off[0]! - stay * 0.6), acceleration: a(off[1]!), endurance: a(stay * 1.2, 5), burst: a(off[2]!), power: a(0, 6),
    guts: Math.round(clampTo(40 + rng.gaussian(15, 15), 30, 95)), handling: rng.int(35, 85), balance: a(0, 6), temperament: rng.int(15, 85),
    pitchAptitude: rng.int(25, 75), strideAptitude: rng.int(25, 75), fatigueResistance: a(-4, 6),
  };
}

/** The single number for a horse whose abilities are given in full: the main abilities' mean, back on the rating scale. */
export function ratingFromAbilities(a: HorseAbilities): Rating {
  const m = (a.speed + a.acceleration + a.endurance + a.burst + a.power + a.balance + a.fatigueResistance) / 7;
  return Math.round(clampTo(2 * (m - 30), 0, 100));
}
