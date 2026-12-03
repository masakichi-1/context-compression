/**
 * Shared value types and module contracts.
 *
 * This file is the single source of truth for data exchanged between modules
 * (simulation ⇄ physics ⇄ AI ⇄ controller ⇄ graphics). See docs/API_CONTRACTS.md.
 */

export interface Vector3 {
  x: number;
  y: number;
  z: number;
}

export const vec3 = (x = 0, y = 0, z = 0): Vector3 => ({ x, y, z });

export type HorseGait = 'stand' | 'walk' | 'trot' | 'canter' | 'gallop';

export type HorseRacePhase = 'preRace' | 'starting' | 'running' | 'finished';

export type Surface = 'turf' | 'dirt';

/** 馬場状態: 良 / 稍重 / 重 / 不良 */
export type Going = 'firm' | 'good' | 'yielding' | 'soft';

/** 天候 (Phase 9-6): drives the lighting, fog and rain; not the physics (the going does that). */
export type Weather = 'sunny' | 'cloudy' | 'rain';

export const WEATHER_LABEL_JA: Record<Weather, string> = { sunny: '晴', cloudy: '曇', rain: '雨' };

/** The weather that usually goes with a going (when a race does not say). */
export function weatherForGoing(going: Going): Weather {
  return going === 'firm' ? 'sunny' : going === 'good' ? 'cloudy' : 'rain';
}

/** 芝の種類 (Phase 9-6): 野芝 (Zoysia, most JRA venues) or 洋芝 (cool-season grasses: 札幌・函館). */
export type Grass = 'noshiba' | 'yoshiba';

export const GOING_LABEL_JA: Record<Going, string> = {
  firm: '良',
  good: '稍重',
  yielding: '重',
  soft: '不良',
};

/**
 * Per-horse race state owned by the simulation (spec §3-2).
 * The renderer reads this; it must never write it.
 *
 * Fields beyond the spec's list are marked "(ext)".
 */
export interface HorseRaceState {
  id: string;
  /** World position (m). Derived from courseProgress/lane via TrackGeometry. */
  position: Vector3;
  /** World velocity (m/s). */
  velocity: Vector3;
  /** World acceleration (m/s²). */
  acceleration: Vector3;
  /** Ground speed along the horse's own path (m/s). Always equals strideLength × strideFrequency. */
  speed: number;
  /** m per stride */
  strideLength: number;
  /** strides per second (Hz) */
  strideFrequency: number;
  /** Remaining exertion reserve, 0..1 (1 = full). Never increases during a race. */
  stamina: number;
  /** Accumulated fatigue, 0..1. Never decreases during a race. */
  fatigue: number;
  /** Day-of-race condition multiplier, 0..1 (0.5 = normal). Phase 1: read-only input. */
  condition: number;
  /** Temperament (0 = calm .. 1 = hot). Phase 1: read-only input; used from Phase 2. */
  temperament: number;
  /** Motivation 0..1. Phase 1: read-only input; used from Phase 2. */
  motivation: number;
  /** Instantaneous balance 0..1 (1 = perfectly balanced). */
  balance: number;
  gait: HorseGait;
  raceState: HorseRacePhase;
  /** Lateral offset from the inner rail (m). Continuous value, not an integer lane index. */
  lane: number;
  /** 障害: height (m) above the ground while the horse is over an obstacle. */
  jumpH?: number;
  /** Distance covered along the inner-rail reference line since the start (m). */
  courseProgress: number;
  /** Speed the horse is currently trying to reach (m/s). */
  targetSpeed: number;
  /** Effort command being applied, 0..1. */
  currentEffort: number;
  isBlocked: boolean;
  isOvertaking: boolean;
  /** (ext) Lateral velocity, + = towards outside (m/s). */
  lateralVelocity: number;
  /** (ext) Actual path length travelled (m). >= courseProgress when running wide. */
  distanceTravelled: number;
  /** (ext) Heading in world XZ plane (rad). */
  heading: number;
  /** (ext) Lateral load ratio a_lat / a_lat_max in the last step. */
  corneringLoad: number;
  /** (ext, Phase 2) 折り合い: 1 = perfectly settled, 0 = uncontrollable. */
  composure: number;
  /** (ext, Phase 2) 手応え as perceived by the rider, 0..1. */
  handFeel: number;
  /** (ext, Phase 10-E) The leading leg of the gallop (手前), and whether the horse is changing it (手前替え). */
  lead?: 'left' | 'right';
  leadChanging?: boolean;
  /** (ext, Phase 2) Concentration, 1 = fully focused, low = ソラを使っている. */
  focus: number;
}

/**
 * Low-level motor command consumed by the physics engine.
 * Controllers (player, AI) produce this; they never write HorseRaceState directly.
 */
export interface HorseMotorCommand {
  /** Desired effort, 0..1 (fraction of currently available top speed). */
  effort: number;
  /** Lateral steering intent, -1 (towards rail) .. +1 (towards outside). */
  steer: number;
  /**
   * Multiplier on metabolic cost (>= 0.5). 1 = efficient running.
   * Phase 2 uses this to express 掛かり / poor rhythm etc.
   */
  metabolicMultiplier?: number;
  /** Additional short-term acceleration factor (>= 0), e.g. whip response. Phase 2. */
  accelerationBoost?: number;
  /** Multiplier on lateral grip in bends (rider posture/balance), 0.8..1.2. Phase 2. */
  gripMultiplier?: number;
  /**
   * Short-term 気合 (0..1), e.g. from the whip: lets a tiring horse briefly find
   * a little more top speed (never above its fresh vMax). Phase 2.
   */
  drive?: number;
  /**
   * External speed limit (m/s) from the race: e.g. a horse directly ahead with
   * no room to pass. The horse checks (decelerates harder than normal easing
   * if needed) instead of running into it. Phase 3.
   */
  speedLimit?: number;
}

/**
 * Raw rider intent for one simulation tick (spec §6-1).
 * Produced by the player's InputMapper or by an AI jockey (Phase 3) — both go
 * through the same PlayerController, so neither gets privileged control.
 */
export interface RiderInput {
  /** 抑える: rein tension, 0 (loose) .. 1 (hard pull). */
  restrain: number;
  /** 追う: pushing intensity, 0..1. */
  push: number;
  /** A push stroke was made this tick (リズム操作). Timing is judged against the stride cycle. */
  pushStroke: boolean;
  /** ムチ: a strike this tick, on the given side. */
  whip: 'left' | 'right' | null;
  /** 見せムチ this tick. */
  showWhip: boolean;
  /** 左右の手綱: -1 (towards rail) .. +1 (towards outside). */
  rein: number;
  /** 姿勢: -1 upright .. +1 low crouch. */
  posture: number;
  /** 障害: the rider asked for the take-off this tick (踏み切り). */
  jump?: boolean;
}

export const NEUTRAL_RIDER_INPUT: Readonly<RiderInput> = Object.freeze({
  restrain: 0,
  push: 0,
  pushStroke: false,
  whip: null,
  showWhip: false,
  rein: 0,
  posture: 0,
});

/**
 * What the horse perceives around it. Phase 2 solo runs supply a scripted
 * context; from Phase 3 the race manager fills it from the real field.
 */
export interface RaceContext {
  /** Seconds since the start. */
  elapsed: number;
  isLeading: boolean;
  /** Distance to the nearest horse behind (m); Infinity when none. */
  gapBehind: number;
  /** Stimulation from horses around (0 = alone, 1 = boxed in a hot pace). */
  pacePressure: number;
  /** A horse directly ahead gives cover (壁), which helps a keen horse settle. */
  hasCover?: boolean;
  /** Head-to-head with a horse alongside in the closing stages (競り合い). */
  duel?: boolean;
}

export const SOLO_RACE_CONTEXT = (elapsed: number): RaceContext => ({
  elapsed,
  isLeading: false,
  gapBehind: Infinity,
  pacePressure: 0,
});
