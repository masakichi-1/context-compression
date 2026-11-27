import { DEFAULT_PHYSICS_CONFIG, type PhysicsConfig } from '../config/PhysicsConfig';
import type { Going, HorseMotorCommand, HorseRaceState } from '../core/Types';
import type { HorseData, HorseRaceDay } from '../horse/HorseEntity';
import { NORMAL_RACE_DAY } from '../horse/HorseEntity';
import { HorsePhysics, type PhysicsDiagnostics } from '../physics/HorsePhysics';
import { RaceCourse, type CourseData } from '../racing/RaceCourse';

/**
 * Phase 1 harness: one horse, no opponents, a scripted riding plan.
 * Used by simulation tests and the development physics view.
 * It is NOT the race manager (that is Phase 3/5).
 */
export type RidingPlan = (state: Readonly<HorseRaceState>, remaining: number, time: number) => HorseMotorCommand;

export interface SoloRunOptions {
  horse: HorseData;
  course: CourseData;
  distance: number;
  going: Going;
  plan: RidingPlan;
  day?: HorseRaceDay;
  lane?: number;
  hz?: number;
  physics?: PhysicsConfig;
  /** Record a sample every N ticks (default 6 = 10 Hz at 60 Hz). */
  sampleEvery?: number;
  /** Safety limit on simulated seconds. */
  maxTime?: number;
}

export interface SoloSample {
  t: number;
  progress: number;
  speed: number;
  stamina: number;
  fatigue: number;
  strideLength: number;
  strideFrequency: number;
  lane: number;
  effort: number;
  gait: HorseRaceState['gait'];
  composure: number;
  handFeel: number;
  focus: number;
}

export interface SoloRunResult {
  finished: boolean;
  /** Seconds, interpolated within the final step. */
  finishTime: number;
  /** Split times every 200 m. */
  splits: { distance: number; time: number }[];
  samples: SoloSample[];
  finalState: HorseRaceState;
  maxSpeed: number;
  distanceTravelled: number;
  ticks: number;
}

export function runSolo(opts: SoloRunOptions): SoloRunResult {
  const cfg = opts.physics ?? DEFAULT_PHYSICS_CONFIG;
  const course = new RaceCourse(opts.course, opts.distance, opts.going);
  const physics = new HorsePhysics(opts.horse, opts.day ?? NORMAL_RACE_DAY, course, cfg);
  return simulateRun(physics, opts, (state, remaining, t) => opts.plan(state, remaining, t));
}

/** Per-tick decision: returns the motor command and an optional post-step hook. */
export type TickDecider = (
  state: Readonly<HorseRaceState>,
  remaining: number,
  t: number,
  dt: number,
) => HorseMotorCommand;

export interface RunLoopOptions {
  distance: number;
  lane?: number;
  hz?: number;
  sampleEvery?: number;
  maxTime?: number;
}

/** Shared fixed-step loop for single-horse runs (raw physics or ridden). */
export function simulateRun(
  physics: HorsePhysics,
  opts: RunLoopOptions,
  decide: TickDecider,
  afterStep?: (state: HorseRaceState, diag: PhysicsDiagnostics, dt: number) => void,
): SoloRunResult {
  const hz = opts.hz ?? 60;
  const dt = 1 / hz;
  const sampleEvery = opts.sampleEvery ?? 6;
  const maxTime = opts.maxTime ?? 600;
  const state = physics.createInitialState(opts.lane ?? 2);
  state.raceState = 'running';

  const samples: SoloSample[] = [];
  const splits: { distance: number; time: number }[] = [];
  let nextSplit = 200;
  let t = 0;
  let ticks = 0;
  let maxSpeed = 0;
  let finishTime = NaN;

  while (t < maxTime) {
    const remaining = opts.distance - state.courseProgress;
    const cmd = decide(state, remaining, t, dt);
    const before = state.courseProgress;
    const diag = physics.step(state, cmd, dt);
    afterStep?.(state, diag, dt);
    t += dt;
    ticks++;
    maxSpeed = Math.max(maxSpeed, state.speed);
    while (state.courseProgress >= nextSplit && nextSplit <= opts.distance) {
      const frac = (nextSplit - before) / (state.courseProgress - before);
      splits.push({ distance: nextSplit, time: t - dt + frac * dt });
      nextSplit += 200;
    }
    if (ticks % sampleEvery === 0) {
      samples.push({
        t,
        progress: state.courseProgress,
        speed: state.speed,
        stamina: state.stamina,
        fatigue: state.fatigue,
        strideLength: state.strideLength,
        strideFrequency: state.strideFrequency,
        lane: state.lane,
        effort: state.currentEffort,
        gait: state.gait,
        composure: state.composure,
        handFeel: state.handFeel,
        focus: state.focus,
      });
    }
    if (state.courseProgress >= opts.distance) {
      const frac = (opts.distance - before) / (state.courseProgress - before);
      finishTime = t - dt + frac * dt;
      state.raceState = 'finished';
      break;
    }
  }

  return {
    finished: state.raceState === 'finished',
    finishTime,
    splits,
    samples,
    finalState: state,
    maxSpeed,
    distanceTravelled: state.distanceTravelled,
    ticks,
  };
}

/** Common riding plans used by tests and the dev view. */
export const RidingPlans = {
  /** Constant effort the whole way. */
  constant:
    (effort: number, steer = 0): RidingPlan =>
    () => ({ effort, steer }),
  /** Ride at `cruise` until `kickAt` metres remain, then all-out. */
  holdThenKick:
    (cruise: number, kickAt: number, steer = 0): RidingPlan =>
    (_s, remaining) => ({ effort: remaining <= kickAt ? 1 : cruise, steer }),
} as const;
