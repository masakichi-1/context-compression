import { create } from 'zustand';
import type { GraphicsQuality } from '../config/GraphicsConfig';
import type { Difficulty } from '../config/DifficultyConfig';
import type { Going } from '../core/Types';
import type { RidingEvaluationResult } from '../jockey/RidingEvaluation';
import type { RaceResult } from '../racing/RaceResult';
import type { ReplayData, TelemetrySample } from '../simulation/RaceReplay';

export type Screen = 'title' | 'setup' | 'race' | 'result' | 'replay' | 'dev';

export interface RaceSettings {
  courseId: string;
  distance: number;
  going: Going;
  /** Index of the player's horse in the sample field. */
  horseIndex: number;
  jockeyId: string;
  difficulty: Difficulty;
  quality: GraphicsQuality;
}

export interface FinishedRace {
  replay: ReplayData;
  result: RaceResult;
  playerTelemetry: TelemetrySample[] | null;
  evaluation: RidingEvaluationResult | null;
}

interface AppState {
  screen: Screen;
  settings: RaceSettings;
  lastRace: FinishedRace | null;
  go: (s: Screen) => void;
  setSettings: (p: Partial<RaceSettings>) => void;
  finishRace: (r: FinishedRace) => void;
}

export const useApp = create<AppState>((set) => ({
  screen: 'title',
  settings: {
    courseId: 'sample-toto-turf',
    distance: 2000,
    going: 'firm',
    horseIndex: 4,
    jockeyId: 'sample-rookie',
    difficulty: 'standard',
    quality: 'medium',
  },
  lastRace: null,
  go: (screen) => set({ screen }),
  setSettings: (p) => set((s) => ({ settings: { ...s.settings, ...p } })),
  finishRace: (lastRace) => set({ lastRace, screen: 'result' }),
}));

/** Simulation speed multiplier from the URL (?speed=4), for automated tests and demos. */
export function urlSpeed(): number {
  if (typeof location === 'undefined') return 1;
  const v = Number(new URLSearchParams(location.search).get('speed'));
  return Number.isFinite(v) && v > 0 ? Math.min(8, v) : 1;
}
