import type { RandomGenerator } from '../core/RandomGenerator';

/**
 * 落馬・競走中止・予後不良: an excessive contact (a horse moved hard onto another at speed) can bring a horse down. The
 * horse is out of the race (競走中止), its rider may be hurt and unable to ride for weeks, and the horse may be lost
 * (予後不良). All of it rare: about one race in forty has a fall.
 */
/** Lateral closing speed (m/s) at which a contact is excessive (a firm cut-in is about 0.5–1). */
export const FALL_APPROACH = 1.3;
/** Only at racing speed (m/s). */
export const FALL_MIN_SPEED = 13;
/** Chance a horse comes down at one tick of excessive contact (scaled up by how hard it was). */
export const FALL_CHANCE = 0.0055;
/** The offender is only sometimes brought down with the hampered horse. */
export const FALL_OFFENDER_SHARE = 0.3;
/** Chance a horse that fell is lost (予後不良). */
export const FATAL_SHARE = 0.12;
/** Chance a rider who fell is hurt (and out for a while). */
export const INJURY_SHARE = 0.7;

export interface AccidentOutcome {
  /** 予後不良: the horse does not survive. */
  fatal: boolean;
  /** 負傷: weeks the rider cannot ride (0 = unhurt). */
  injuryWeeks: number;
}

/** What follows a fall: whether the horse is lost and how long the rider is out (mostly a few weeks, sometimes months). */
export function rollOutcome(rng: RandomGenerator): AccidentOutcome {
  const fatal = rng.chance(FATAL_SHARE);
  if (!rng.chance(INJURY_SHARE)) return { fatal, injuryWeeks: 0 };
  const x = rng.next();
  const injuryWeeks = x < 0.5 ? rng.int(1, 4) : x < 0.8 ? rng.int(5, 12) : rng.int(13, 40);
  return { fatal, injuryWeeks };
}
