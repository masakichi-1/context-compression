import type { CareerRace, CareerState, Offer } from './CareerTypes';

/** The player's ride offers this week = the bookings that came to the player (spec §12-2). */
/** 騎乗停止 (riding suspension): the jockey cannot ride until the week the suspension ends. */
export const suspendedUntil = (state: CareerState, jockeyId: string): number => state.suspensions?.[jockeyId] ?? 0;
/** Cannot ride this week: suspended, or retired (引退). */
export const isSuspended = (state: CareerState, jockeyId: string, week = state.week): boolean => suspendedUntil(state, jockeyId) > week || (state.injured?.[jockeyId] ?? 0) > week || state.jockeys.find((j) => j.id === jockeyId)?.retired === true;

export function offersFor(state: CareerState, races: CareerRace[]): Offer[] {
  const out: Offer[] = [];
  for (const r of races) {
    r.jockeyIds.forEach((j, i) => {
      if (j === state.playerId) out.push({ raceId: r.id, horseId: r.horseIds[i]!, status: 'open' });
    });
  }
  return out;
}
