import type { RandomGenerator } from '../core/RandomGenerator';
import type { CareerHorse, Owner, RaceClass } from './CareerTypes';
import { isGraded } from './CareerTypes';

/**
 * Owners care mostly about results (spec §12-3), judged against what the
 * horse was expected to do (its ability rank in the field), so a good ride on
 * a weak horse is noticed.
 */
export function ownerTrustDelta(place: number, expectedPlace: number, fieldSize: number, raceClass: RaceClass, evaluation: number | null): number {
  const vsExpected = Math.max(-5, Math.min(6, (expectedPlace - place) * (12 / fieldSize)));
  const win = place === 1 ? 5 + (isGraded(raceClass) ? 7 : 0) : 0;
  return Math.round((vsExpected + win + (evaluation === null ? 0 : 0.05 * (evaluation - 55))) * 10) / 10;
}

export interface MainJockeyInput {
  horse: CareerHorse;
  owner: Owner;
  ownerTrust: number;
  trainerTrust: number;
  playerRep: number;
  /** Best reputation among AI jockeys who could ride the horse instead. */
  rivalRep: number;
  lastPlace: number;
}

/**
 * 主戦騎手 decision (spec §12-4): not a fixed trust threshold. The owner's
 * policy weighs loyalty, results or the competing jockeys' standing.
 * Returns 'appoint', 'dismiss' or 'keep'.
 */
export function considerMainJockey(i: MainJockeyInput, rng: RandomGenerator): 'appoint' | 'dismiss' | 'keep' {
  const isMain = i.horse.mainJockeyId === 'player';
  if (isMain) {
    const floor = i.owner.policy === 'loyal' ? 30 : 42;
    return i.ownerTrust < floor ? 'dismiss' : 'keep';
  }
  if (i.horse.playerRides < 2 || i.ownerTrust < 55 || i.trainerTrust < 45) return 'keep';
  let p: number;
  switch (i.owner.policy) {
    case 'loyal':
      p = 0.55;
      break;
    case 'results':
      p = i.lastPlace <= 3 ? 0.5 : 0.08;
      break;
    case 'bigName':
      p = i.playerRep >= 0.8 * i.rivalRep ? 0.45 : 0.04;
      break;
  }
  // An established big-name main jockey is hard to displace.
  if (i.horse.mainJockeyId && i.rivalRep > i.playerRep) p *= 0.4;
  return rng.chance(p) ? 'appoint' : 'keep';
}
