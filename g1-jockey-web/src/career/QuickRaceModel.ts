import { RandomGenerator } from '../core/RandomGenerator';
import { apprenticeAllowance, avgSkill, horseDataAt, horseRating } from './CareerProgression';
import type { CareerRace, CareerState } from './CareerTypes';

/** Spread of luck in a race (a favourite of a big field wins about a third of the time). */
export const QUICK_NOISE = 10;

export interface QuickPlacing {
  horseId: string;
  jockeyId: string;
  place: number;
  time: number;
}

/**
 * Fast statistical result for races the player does not ride in (or a
 * headless career simulation). Not the physics: horse rating + jockey skill +
 * surface/distance fit + noise. Documented as a simplified model.
 */
export function quickRace(state: CareerState, race: CareerRace): QuickPlacing[] {
  const rng = new RandomGenerator(`${race.seed}:quick`);
  const surface = race.courseId.includes('dirt') ? 'dirt' : 'turf';
  const scored = race.horseIds.map((hid, i) => {
    const h = state.horses.find((x) => x.data.id === hid)!;
    const j = state.jockeys.find((x) => x.id === race.jockeyIds[i])!;
    const d = horseDataAt(h, state.week);
    const surf = d.aptitudes.surface[surface] / 100;
    const stay = (d.abilities.endurance - 55) * ((race.distance - 1800) / 1200) * 0.15;
    const score = horseRating(h, state.week) + 0.15 * (avgSkill(j) - 55) + 1.2 * apprenticeAllowance(j) + 4 * (surf - 0.7) + stay + rng.gaussian(0, QUICK_NOISE);
    return { horseId: hid, jockeyId: j.id, score };
  });
  scored.sort((a, b) => b.score - a.score);
  const base = race.distance / 16.4 + rng.gaussian(0, 0.6);
  return scored.map((s, i) => ({ horseId: s.horseId, jockeyId: s.jockeyId, place: i + 1, time: base + (scored[0]!.score - s.score) * 0.09 }));
}
