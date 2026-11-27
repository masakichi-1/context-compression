import type { CareerState } from './CareerTypes';

export interface AchievementDef {
  id: string;
  label: string;
  test: (s: CareerState) => boolean;
}

const player = (s: CareerState) => s.jockeys.find((j) => j.id === s.playerId)!;

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'first-ride', label: '初騎乗', test: (s) => player(s).record.rides >= 1 },
  { id: 'first-win', label: '初勝利', test: (s) => player(s).record.wins >= 1 },
  { id: 'wins-10', label: '通算10勝', test: (s) => player(s).record.wins >= 10 },
  { id: 'wins-50', label: '通算50勝', test: (s) => player(s).record.wins >= 50 },
  { id: 'wins-100', label: '通算100勝', test: (s) => player(s).record.wins >= 100 },
  { id: 'first-graded-ride', label: '重賞初騎乗', test: (s) => s.history.some((h) => ['g1', 'g2', 'g3'].includes(h.raceClass)) },
  { id: 'first-graded-win', label: '重賞初制覇', test: (s) => player(s).record.gradedWins >= 1 },
  { id: 'first-g1-ride', label: 'GⅠ初騎乗', test: (s) => s.history.some((h) => h.raceClass === 'g1') },
  { id: 'first-g1-win', label: 'GⅠ初制覇', test: (s) => player(s).record.g1Wins >= 1 },
  { id: 'main-jockey', label: '初の主戦騎手', test: (s) => s.horses.some((h) => h.mainJockeyId === s.playerId) },
];

/** Adds newly earned achievements; returns their ids. */
export function checkAchievements(s: CareerState): string[] {
  const have = new Set(s.achievements.map((a) => a.id));
  const fresh = ACHIEVEMENTS.filter((a) => !have.has(a.id) && a.test(s)).map((a) => a.id);
  for (const id of fresh) s.achievements.push({ id, week: s.week });
  return fresh;
}
