import { RandomGenerator } from '../core/RandomGenerator';
import { avgSkill, reputation } from './CareerProgression';
import { PRIZE, isGraded, type CareerState } from './CareerTypes';
import { recordSeason } from './Leading';
import type { GridRace } from './ProgramCalendar';
import { isSuspended } from './RideOfferManager';
import { venueOnDate, type DayInfo } from './RaceEntryManager';

const SHARE = [1, 0.4, 0.25, 0.15, 0.1];

/**
 * The races at the courses where the player is not: no horse is kept for them, only the jockeys' results — who rode
 * where that day (see venueOnDate), and who won — so the season's ranking (リーディング) and the jockeys' records are
 * as full as if every race of the weekend had been run. Simplified: the winner is drawn by the jockeys' skill, name and luck.
 */
export function runAbstractVenues(state: CareerState, program: GridRace[], playerVenue: Record<string, string>): void {
  const dates = [...new Set(program.map((r) => r.date))];
  for (const date of dates) {
    const day: DayInfo = {
      venues: [...new Set(program.filter((r) => r.date === date).map((r) => r.venueId))].sort(),
      graded: [...new Set(program.filter((r) => r.date === date && r.graded).map((r) => r.venueId))],
    };
    for (const venue of day.venues) {
      if (venue === playerVenue[date]) continue;
      const here = state.jockeys.filter((j) => !j.isPlayer && !isSuspended(state, j.id) && venueOnDate(state, j, date, day) === venue);
      if (here.length < 4) continue;
      for (const race of program.filter((r) => r.date === date && r.venueId === venue).sort((a, b) => a.raceNo - b.raceNo)) {
        const rng = new RandomGenerator(`${state.seed}:abs:${state.week}:${date}:${venue}:${race.raceNo}`);
        // a jockey rides in most, not all, of the races of the day
        const field = here.filter(() => rng.chance(0.7)).slice(0, 16);
        if (field.length < 4) continue;
        const scored = field
          .map((j) => ({ j, s: (avgSkill(j) - 55) / 8 + reputation(j, state.week) / 60 + rng.gaussian(0, 1.5) }))
          .sort((a, b) => b.s - a.s);
        scored.forEach(({ j }, i) => {
          const prize = Math.round(PRIZE[race.raceClass] * (SHARE[i] ?? 0));
          j.record.rides++;
          j.record.earnings += Math.round(prize * 0.05);
          if (i === 0) {
            j.record.wins++;
            j.recentWins.push(state.week);
            if (isGraded(race.raceClass)) j.record.gradedWins++;
            if (race.raceClass === 'g1') j.record.g1Wins++;
          } else if (i < 3) j.record.places++;
          recordSeason(state, j.id, i + 1, Math.round(prize * 0.05), isGraded(race.raceClass));
        });
      }
    }
  }
}
