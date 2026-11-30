import { RandomGenerator } from '../core/RandomGenerator';
import { reputation } from './CareerProgression';
import { WEEKS_PER_YEAR, type CareerState } from './CareerTypes';

/**
 * 知り合う調教師: the player debuts at the home stable (所属厩舎) and at first only its horses book the player.
 * Each week an unknown stable may notice the player, the more so the more the player has won lately and the better
 * the name: so offers from other stables arrive, then stronger horses with them. A stable whose horse the player
 * beat in a graded race, or the home stable's trust, does not change this: it is wins and name that open doors.
 */
export function introductionChance(state: CareerState): number {
  const p = state.jockeys.find((j) => j.id === state.playerId)!;
  const recent = p.recentWins.filter((w) => w > state.week - WEEKS_PER_YEAR).length;
  const rep = Math.max(0, reputation(p, state.week));
  const homeTrust = (state.trust.trainers[state.homeTrainerId] ?? 30) - 30; // the master vouching for the apprentice
  const home = state.trainers.find((t) => t.id === state.homeTrainerId)?.style;
  const k = home === 'mentor' ? 1.4 : home === 'closed' ? 0.7 : 1; // a mentor spreads the apprentice's name
  // an apprentice who is hardly riding gets noticed sooner: another stable takes pity (so a closed master is not a dead end)
  const ridden = state.history.filter((h) => h.week > state.week - WEEKS_PER_YEAR).length;
  const pity = ridden < 40 ? 2.5 : 1;
  return Math.min(0.2, pity * k * (0.002 + 0.003 * recent + 0.0008 * rep + 0.0002 * Math.max(0, homeTrust)));
}

/** Runs once a week; returns the stables that began sending offers. */
export function introduceTrainers(state: CareerState): string[] {
  if (!state.knownTrainers) return [];
  const rng = new RandomGenerator(`${state.seed}:intro:${state.week}`);
  // the chance is per stable and tuned for eight; with more stables each one is proportionally less likely
  const p = introductionChance(state) * (8 / Math.max(8, state.trainers.filter((t) => !t.retired).length));
  const fresh: string[] = [];
  const unknown = state.trainers.filter((t) => !t.retired && !state.knownTrainers!.includes(t.id));
  // at most one new stable a week
  for (const t of unknown) {
    if (rng.chance(p)) {
      fresh.push(t.id);
      break;
    }
  }
  for (const id of fresh) {
    state.knownTrainers.push(id);
    (state.introductions ??= []).push({ trainerId: id, week: state.week });
  }
  return fresh;
}
