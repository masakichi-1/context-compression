import type { RunningStyle } from '../horse/HorseAttributes';

export interface RunnerResult {
  place: number;
  index: number;
  gate: number;
  horseId: string;
  horseName: string;
  jockeyId: string;
  runningStyle: RunningStyle;
  /** Finish time (s); NaN if not finished. */
  time: number;
  /** 着差 to the horse in front. */
  margin: string;
  /** The same margin in lengths (馬身); 0 for the winner. */
  marginLengths: number;
  /** Mean lane over the race (m from rail). */
  meanLane: number;
  /** Place at fixed points (fractions 0.25, 0.5, 0.75 of the distance). */
  placeAt: number[];
  blockedSeconds: number;
  contacts: number;
  overtakes: number;
  meanKakari: number;
  finalStamina: number;
  /** Ground actually covered up to the finish line minus race distance (m) — 距離ロス. */
  extraDistance: number;
  /** 上がり3F: time for the last 600 m (s). */
  last600: number;
  /** Distance behind the leader at half way (m). */
  behindAtHalf: number;
  /** Distance-to-go when the jockey started the main drive; null for external riders. */
  kickAt: number | null;
  external: boolean;
  /** 失格: excluded after the stewards' inquiry (placed last). */
  disqualified?: boolean;
  /** 落馬 (競走中止): came down in the race; no time, placed after those who finished. */
  fell?: boolean;
}

export interface RaceResult {
  finished: boolean;
  simulatedSeconds: number;
  runners: RunnerResult[];
  /** Time the leader passed each 200 m point. */
  leaderSplits: { distance: number; time: number }[];
  /** First 1000 m time (pace indicator). */
  first1000: number;
  totalContacts: number;
  /** 落馬・競走中止 and what followed: 予後不良 (the horse was lost) and 負傷 (weeks the rider cannot ride). */
  accidents: { index: number; horseName: string; horseId: string; jockeyId: string; fatal: boolean; injuryWeeks: number }[];
  /** 審議: every interference the stewards looked at (whether or not it changed the order). */
  inquired: { offender: number; victim: number; offenderName: string; victimName: string; lostMeters: number }[];
  /** 降着 made after the stewards' inquiry (empty when there was none). */
  stewards: { penalty: 'demotion' | 'disqualified'; suspensionWeeks: number; offender: number; victim: number; offenderName: string; victimName: string; from: number; to: number; lostMeters: number; gapMeters: number }[];
}
