import { create } from 'zustand';
import type { GraphicsQuality } from '../config/GraphicsConfig';
import type { Difficulty } from '../config/DifficultyConfig';
import type { Going, Weather } from '../core/Types';
import type { VenueContext } from '../graphics/environment/Facilities';
import type { RidingEvaluationResult } from '../jockey/RidingEvaluation';
import type { RaceResult } from '../racing/RaceResult';
import type { ReplayData, RaceSpec, TelemetrySample } from '../simulation/RaceReplay';
import type { CareerManager, RideOutcome } from '../career/CareerManager';
import type { DataRepository } from '../data/DataRepository';

export type Screen = 'title' | 'setup' | 'race' | 'result' | 'replay' | 'dev' | 'career' | 'careerStart' | 'world';

/** A race to run on the race screen (quick race or career race). */
export interface RaceRequest {
  spec: RaceSpec;
  repo: DataRepository;
  mode: 'quick' | 'career';
  /** Career race id (career mode). */
  raceId?: string;
  /** Trainer's instruction shown before the start (career mode). */
  instruction?: string;
  title?: string;
  /** The JRA venue around the race (Phase 9-8), for the 3D scene. */
  venue?: VenueContext | null;
}

export interface RaceSettings {
  /** JRA venue id (Phase 9-8), or null for the sample courses. */
  venueId: string | null;
  courseId: string;
  distance: number;
  going: Going;
  /** 天候, or 'auto' (from the going). */
  weather: Weather | 'auto';
  /** Index of the player's horse in the sample field. */
  horseIndex: number;
  jockeyId: string;
  difficulty: Difficulty;
  quality: GraphicsQuality;
}

export interface FinishedRace {
  replay: ReplayData;
  /** Data the race was built from (career races use the career's horses). */
  repo: DataRepository;
  result: RaceResult;
  playerTelemetry: TelemetrySample[] | null;
  evaluation: RidingEvaluationResult | null;
  /** Career consequences of the ride (career mode). */
  career?: RideOutcome;
  title?: string;
  /** The JRA venue (for the replay's scene). */
  venue?: VenueContext | null;
  /** The 判定写真 taken when the winner crossed the line (a JPEG data URL), if one was taken. */
  photoUrl?: string;
}

interface AppState {
  screen: Screen;
  settings: RaceSettings;
  lastRace: FinishedRace | null;
  raceRequest: RaceRequest | null;
  career: CareerManager | null;
  /** Bumped after every career mutation so views re-render. */
  careerRev: number;
  saveStatus: string | null;
  go: (s: Screen) => void;
  setSettings: (p: Partial<RaceSettings>) => void;
  finishRace: (r: FinishedRace) => void;
  requestRace: (r: RaceRequest | null) => void;
  setCareer: (c: CareerManager | null) => void;
  touchCareer: (saveStatus?: string | null) => void;
}

export const useApp = create<AppState>((set) => ({
  screen: 'title',
  settings: {
    venueId: null,
    courseId: 'sample-toto-turf',
    distance: 2000,
    going: 'firm',
    weather: 'auto',
    horseIndex: 4,
    jockeyId: 'sample-rookie',
    difficulty: 'standard',
    quality: 'medium',
  },
  lastRace: null,
  raceRequest: null,
  career: null,
  careerRev: 0,
  saveStatus: null,
  go: (screen) => set({ screen }),
  setSettings: (p) => set((s) => ({ settings: { ...s.settings, ...p } })),
  finishRace: (lastRace) => set({ lastRace, screen: 'result' }),
  requestRace: (raceRequest) => set({ raceRequest }),
  setCareer: (career) => set((s) => ({ career, careerRev: s.careerRev + 1 })),
  touchCareer: (saveStatus) => set((s) => ({ careerRev: s.careerRev + 1, ...(saveStatus !== undefined ? { saveStatus } : {}) })),
}));

/** Graphics quality override from the URL (?quality=low), for automated tests on slow machines. */
export function urlQuality(): GraphicsQuality | null {
  if (typeof location === 'undefined') return null;
  const q = new URLSearchParams(location.search).get('quality');
  return q === 'low' || q === 'medium' || q === 'high' ? q : null;
}

/** Simulation speed multiplier from the URL (?speed=4), for automated tests and demos. */
export function urlSpeed(): number {
  if (typeof location === 'undefined') return 1;
  const v = Number(new URLSearchParams(location.search).get('speed'));
  return Number.isFinite(v) && v > 0 ? Math.min(8, v) : 1;
}
