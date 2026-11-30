import { WEEKS_PER_YEAR, type CareerState } from './CareerTypes';

/**
 * リーディング: the season's jockey ranking (wins, then earnings). Each jockey's wins and earnings of the running
 * season are kept in `state.leading`; when a season ends the winner and the player's place go into
 * `state.leadingHistory`. It only counts the career's own races, so it changes nothing about how a race is run.
 */
export interface SeasonStat {
  rides: number;
  wins: number;
  graded: number;
  earnings: number;
}
export interface LeadingRow extends SeasonStat {
  rank: number;
  jockeyId: string;
  name: string;
  isPlayer: boolean;
}

export const seasonOf = (week: number): number => Math.floor(week / WEEKS_PER_YEAR);

export function recordSeason(s: CareerState, jockeyId: string, place: number, earnings: number, graded: boolean): void {
  const season = seasonOf(s.week);
  if (!s.leading || s.leading.season !== season) s.leading = { season, stats: {} };
  const st = (s.leading.stats[jockeyId] ??= { rides: 0, wins: 0, graded: 0, earnings: 0 });
  st.rides++;
  st.earnings += earnings;
  if (place === 1) {
    st.wins++;
    if (graded) st.graded++;
  }
}

/** The ranking of the running season: everyone, best first. */
export function standings(s: CareerState): LeadingRow[] {
  const stats = s.leading && s.leading.season === seasonOf(s.week) ? s.leading.stats : {};
  const rows = s.jockeys.filter((j) => !j.retired).map((j) => ({ jockeyId: j.id, name: j.name, isPlayer: j.isPlayer, ...(stats[j.id] ?? { rides: 0, wins: 0, graded: 0, earnings: 0 }) }));
  rows.sort((a, b) => b.wins - a.wins || b.earnings - a.earnings || a.rides - b.rides || a.jockeyId.localeCompare(b.jockeyId));
  return rows.map((r, i) => ({ ...r, rank: i + 1 }));
}

export const playerStanding = (s: CareerState): LeadingRow => standings(s).find((r) => r.isPlayer)!;

/** Closes the season that has just ended (call when the week passes a year boundary). */
export function closeSeason(s: CareerState): void {
  const season = s.leading?.season ?? seasonOf(s.week) - 1;
  const rows = s.leading && s.leading.season === season ? standingsOf(s, s.leading.stats) : [];
  if (rows.length === 0) return;
  const top = rows[0]!;
  const me = rows.find((r) => r.isPlayer)!;
  (s.leadingHistory ??= []).push({ season, jockeyId: top.jockeyId, name: top.name, wins: top.wins, playerRank: me.rank, playerWins: me.wins });
  s.leading = { season: season + 1, stats: {} };
}

function standingsOf(s: CareerState, stats: Record<string, SeasonStat>): LeadingRow[] {
  const rows = s.jockeys.filter((j) => !j.retired).map((j) => ({ jockeyId: j.id, name: j.name, isPlayer: j.isPlayer, ...(stats[j.id] ?? { rides: 0, wins: 0, graded: 0, earnings: 0 }) }));
  rows.sort((a, b) => b.wins - a.wins || b.earnings - a.earnings || a.rides - b.rides || a.jockeyId.localeCompare(b.jockeyId));
  return rows.map((r, i) => ({ ...r, rank: i + 1 }));
}

/** Best place the player has finished a season in, or null before the first season ends. */
export const bestLeadingRank = (s: CareerState): number | null => ((s.leadingHistory ?? []).length ? Math.min(...s.leadingHistory!.map((h) => h.playerRank)) : null);
