import type { DataRepository } from '../../data/DataRepository';
import type { HorseData } from '../../horse/HorseEntity';
import type { JockeyData } from '../../jockey/JockeyEntity';
import type { RaceSettings } from '../appStore';
import type { RaceSpec } from '../../simulation/RaceReplay';

export const STYLE_JA: Record<string, string> = { front: '逃げ', stalker: '先行', midpack: '差し', closer: '追込' };

export const fieldHorses = (repo: DataRepository): HorseData[] => repo.horses().filter((h) => h.id.startsWith('sample-field-'));
export const aiJockeys = (repo: DataRepository): JockeyData[] => repo.jockeys().filter((j) => j.id.startsWith('sample-ai-'));
export const playerJockeys = (repo: DataRepository): JockeyData[] => repo.jockeys().filter((j) => !j.id.startsWith('sample-ai-'));

/** Race spec from the player's settings: the sample field, AI jockeys, the player on the chosen horse. */
export function specFromSettings(repo: DataRepository, s: RaceSettings, seed: string, spectate = false): RaceSpec {
  const horses = fieldHorses(repo);
  const ai = aiJockeys(repo);
  const playerIndex = spectate ? -1 : Math.min(horses.length - 1, Math.max(0, s.horseIndex));
  return {
    courseId: s.courseId,
    distance: s.distance,
    going: s.going,
    ...(s.weather !== 'auto' ? { weather: s.weather } : {}),
    seed,
    playerIndex,
    entries: horses.map((h, i) => ({ horseId: h.id, jockeyId: i === playerIndex ? s.jockeyId : ai[i % ai.length]!.id })),
  };
}
