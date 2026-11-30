import type { CareerState } from './CareerTypes';
import { isGraded, type RaceClass } from './CareerTypes';

/**
 * Rivalries (spec §12-5) grow from real racing: finishing next to the player,
 * especially in big races. No in-race bias against the player is involved.
 */
export function updateRivalry(state: CareerState, placings: { jockeyId: string; place: number }[], raceClass: RaceClass): void {
  const me = placings.find((p) => p.jockeyId === state.playerId);
  if (!me) return;
  for (const p of placings) {
    if (p.jockeyId === state.playerId) continue;
    const r = (state.rivalry[p.jockeyId] ??= { score: 0, ahead: 0, behind: 0 });
    if (p.place < me.place) r.ahead++;
    else r.behind++;
    const close = Math.abs(p.place - me.place) === 1 && Math.min(p.place, me.place) <= 5;
    if (close) r.score += isGraded(raceClass) ? 3 : 1.5;
  }
}

export function topRivals(state: CareerState, n = 3): { id: string; name: string; score: number; ahead: number; behind: number; wins: number }[] {
  return Object.entries(state.rivalry)
    .filter(([id]) => state.jockeys.find((x) => x.id === id)?.retired !== true)
    .map(([id, r]) => {
      const j = state.jockeys.find((x) => x.id === id)!;
      return { id, name: j.name, score: r.score, ahead: r.ahead, behind: r.behind, wins: j.record.wins };
    })
    .sort((a, b) => b.score - a.score || b.wins - a.wins)
    .slice(0, n);
}
