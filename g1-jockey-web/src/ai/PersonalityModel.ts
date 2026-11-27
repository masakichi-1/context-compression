import type { RunningStyle } from '../horse/HorseAttributes';
import type { JockeyData, JockeyStyle } from '../jockey/JockeyEntity';

/** Normalised (0..1) riding tendencies of an AI jockey (spec §7-4). */
export interface Personality {
  aggression: number;
  railPreference: number;
  patience: number;
  riskTolerance: number;
}

const NEUTRAL_STYLE: JockeyStyle = { aggression: 50, railPreference: 50, patience: 50, riskTolerance: 50 };

export function personalityOf(jockey: JockeyData): Personality {
  const s = jockey.style ?? NEUTRAL_STYLE;
  const n = (v: number) => Math.min(1, Math.max(0, v / 100));
  return { aggression: n(s.aggression), railPreference: n(s.railPreference), patience: n(s.patience), riskTolerance: n(s.riskTolerance) };
}

/** Target place in the field during the race, as a fraction (0 = leading, 1 = last). */
export function targetRankFraction(style: RunningStyle, p: Personality): number {
  const base = { front: 0, stalker: 0.22, midpack: 0.5, closer: 0.82 }[style];
  return Math.min(1, Math.max(0, base - 0.15 * (p.aggression - 0.5)));
}

/** Planned distance-to-go at which to start the main drive (m), before per-race jitter. */
export function plannedKickDistance(style: RunningStyle, p: Personality, enduranceN: number, burstN: number): number {
  const base = { front: 450, stalker: 470, midpack: 490, closer: 500 }[style];
  return base + 300 * (enduranceN - 0.5) - 150 * (burstN - 0.5) + 120 * (p.aggression - 0.5);
}
