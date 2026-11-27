import type { HorseAbilities, HorseAptitudes } from './HorseAttributes';

export type Sex = 'colt' | 'filly' | 'gelding' | 'horse' | 'mare';

/** Static horse record as loaded from data (public/data/horses/*.json). */
export interface HorseData {
  id: string;
  name: string;
  sex: Sex;
  age: number;
  coat: string;
  /** Data provenance flag: `sample` records are development fixtures, not game content. */
  dataStatus: 'sample' | 'content';
  abilities: HorseAbilities;
  aptitudes: HorseAptitudes;
  /** Left/right drift tendency -1 (hangs towards the rail) .. +1 (hangs out). モタれ / ササる. */
  lateralBias: number;
  /** Behavioural quirks (0..100). */
  quirks: HorseQuirks;
}

export interface HorseQuirks {
  /** ソラを使う傾向: tendency to idle once in front. */
  idling: number;
  /** ムチへの反応の良さ. */
  whipResponse: number;
}

/** Race-day variable state of a horse (spec §11, condition). */
export interface HorseRaceDay {
  /** 0..1, 0.5 = normal */
  condition: number;
  /** 0..1 */
  motivation: number;
  /** Weight carried relative to the standard (kg); negative = lighter, e.g. an apprentice allowance (減量). */
  weightDelta?: number;
}

export const NORMAL_RACE_DAY: HorseRaceDay = { condition: 0.5, motivation: 0.5 };
