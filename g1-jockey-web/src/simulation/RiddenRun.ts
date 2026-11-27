import { DEFAULT_PHYSICS_CONFIG } from '../config/PhysicsConfig';
import { DEFAULT_RIDING_CONFIG, type RidingConfig } from '../config/RidingConfig';
import { RandomGenerator } from '../core/RandomGenerator';
import { NEUTRAL_RIDER_INPUT, SOLO_RACE_CONTEXT, type HorseRaceState, type RaceContext, type RiderInput } from '../core/Types';
import type { JockeyData } from '../jockey/JockeyEntity';
import { PlayerController, type RiderFeedback } from '../controller/PlayerController';
import { NORMAL_RACE_DAY } from '../horse/HorseEntity';
import { HorsePhysics } from '../physics/HorsePhysics';
import { RaceCourse } from '../racing/RaceCourse';
import { simulateRun, type SoloRunOptions, type SoloRunResult } from './SoloRun';

/** A scripted rider: decides RiderInput each tick from what a rider can sense. */
export type RiderScript = (
  state: Readonly<HorseRaceState>,
  remaining: number,
  t: number,
  fb: RiderFeedback,
) => RiderInput;

export interface RiddenRunOptions extends Omit<SoloRunOptions, 'plan'> {
  jockey: JockeyData;
  script: RiderScript;
  seed?: number | string;
  riding?: RidingConfig;
  /** Phase 2 solo: scripted surroundings. Defaults to a lone horse. */
  context?: (state: Readonly<HorseRaceState>, t: number) => RaceContext;
}

export interface RiddenRunResult extends SoloRunResult {
  /** Mean 掛かり over the race. */
  meanKakari: number;
  maxKakari: number;
  whipStrikes: number;
  /** Mean |true hand feel − perceived| — perception error. */
  meanPerceptionError: number;
}

/**
 * Phase 2 harness: one horse, a jockey and a riding script, through the full
 * rider layer (PlayerController) into the physics. Deterministic for a seed.
 */
export function runRidden(opts: RiddenRunOptions): RiddenRunResult {
  const course = new RaceCourse(opts.course, opts.distance, opts.going);
  const physics = new HorsePhysics(opts.horse, opts.day ?? NORMAL_RACE_DAY, course, opts.physics ?? DEFAULT_PHYSICS_CONFIG);
  const rng = new RandomGenerator(opts.seed ?? 'ridden-run');
  const ctrl = new PlayerController(opts.horse, opts.jockey, physics, rng.fork(opts.horse.id), opts.riding ?? DEFAULT_RIDING_CONFIG);
  const ctxFn = opts.context ?? ((_s, t) => SOLO_RACE_CONTEXT(t));
  let kSum = 0;
  let kMax = 0;
  let errSum = 0;
  let n = 0;
  const result = simulateRun(
    physics,
    opts,
    (state, remaining, t, dt) => {
      const input = opts.script(state, remaining, t, ctrl.feedback(state));
      return ctrl.command(state, input, ctxFn(state, t), Math.max(0, remaining / opts.distance), dt);
    },
    (state, diag, dt) => {
      ctrl.observe(state, diag, dt);
      const K = ctrl.mind.kakari;
      kSum += K;
      kMax = Math.max(kMax, K);
      errSum += Math.abs(ctrl.feel.trueValue - ctrl.feel.perceived);
      n++;
    },
  );
  return {
    ...result,
    meanKakari: kSum / Math.max(1, n),
    maxKakari: kMax,
    whipStrikes: ctrl.whip.strikes,
    meanPerceptionError: errSum / Math.max(1, n),
  };
}

export interface ScriptOptions {
  /** Steady rein tension until the kick (0 = loose). */
  restrain?: number;
  /** Start pushing when this many metres remain. */
  kickAt?: number;
  /** Make push strokes in the kick; phase error in strides (0 = perfect, 0.5 = worst). Null = no strokes. */
  strokePhaseError?: number | null;
  /** Whip interval (s) during the kick; null = never. */
  whipEvery?: number | null;
  whipSide?: 'left' | 'right';
  /** Only whip when this many metres or fewer remain (default: whole kick). */
  whipWithin?: number;
  /** Jerky hands: oscillate rein tension with this amplitude while restraining. */
  jerkAmplitude?: number;
  /** Rein correction against モタれ: multiply observed hang by this and steer against it. */
  correctHang?: number;
  /** 見せムチ when focus drops below this. */
  showWhipBelowFocus?: number | null;
  posture?: number;
}

/** Parametric scripted rider used by tests, tuning and the dev view. */
export function scriptedRider(o: ScriptOptions = {}): RiderScript {
  const restrain = o.restrain ?? 0;
  const kickAt = o.kickAt ?? 400;
  const strokeErr = o.strokePhaseError === undefined ? null : o.strokePhaseError;
  const whipEvery = o.whipEvery ?? null;
  let prevPhase = 0;
  let lastWhip = -Infinity;
  let lastShow = -Infinity;
  return (_s, remaining, t, fb) => {
    const kicking = remaining <= kickAt;
    const input: RiderInput = { ...NEUTRAL_RIDER_INPUT, posture: o.posture ?? 0 };
    if (!kicking) {
      const jerk = o.jerkAmplitude ? o.jerkAmplitude * Math.sin(t * 2 * Math.PI * 1.5) : 0;
      input.restrain = Math.max(0, Math.min(1, restrain + jerk));
    } else {
      input.push = 1;
      input.posture = o.posture ?? 1;
      if (strokeErr !== null) {
        const target = ((strokeErr % 1) + 1) % 1;
        const crossed = prevPhase <= fb.stridePhase ? prevPhase < target && fb.stridePhase >= target : prevPhase < target || fb.stridePhase >= target;
        input.pushStroke = crossed;
      }
      if (whipEvery !== null && remaining <= (o.whipWithin ?? Infinity) && t - lastWhip >= whipEvery) {
        input.whip = o.whipSide ?? 'right';
        lastWhip = t;
      }
    }
    if (o.showWhipBelowFocus != null && fb.focus < o.showWhipBelowFocus && t - lastShow > 2) {
      input.showWhip = true;
      lastShow = t;
    }
    if (o.correctHang) input.rein = Math.max(-1, Math.min(1, -fb.hang * o.correctHang));
    prevPhase = fb.stridePhase;
    return input;
  };
}
