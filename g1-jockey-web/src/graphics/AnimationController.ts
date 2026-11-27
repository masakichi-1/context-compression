import type { HorseGait } from '../core/Types';

/**
 * Procedural gait animation (spec §9-2, §9-3). Pure functions: a pose is
 * computed from simulation values only, so what the player sees is in step
 * with the stride phase the rhythm system judges (spec §6-2).
 */
export type LegId = 'LF' | 'RF' | 'LH' | 'RH';
export const LEGS: readonly LegId[] = ['LF', 'RF', 'LH', 'RH'];

/** Footfall phase offsets per gait (right lead for canter/gallop). */
export const GAIT_OFFSETS: Record<HorseGait, Record<LegId, number>> = {
  stand: { LF: 0, RF: 0, LH: 0, RH: 0 },
  walk: { LH: 0, LF: 0.25, RH: 0.5, RF: 0.75 },
  trot: { LF: 0, RH: 0, RF: 0.5, LH: 0.5 },
  canter: { LH: 0, RH: 0.33, LF: 0.33, RF: 0.66 },
  gallop: { LH: 0, RH: 0.1, LF: 0.4, RF: 0.5 },
};

const GAIT_AMPLITUDE: Record<HorseGait, number> = { stand: 0, walk: 0.28, trot: 0.4, canter: 0.55, gallop: 0.75 };

export interface PoseInput {
  gait: HorseGait;
  /** Stride phase 0..1. */
  phase: number;
  strideLength: number;
  speed: number;
  fatigue: number;
  /** 1 − 掛かり */
  composure: number;
  /** Rider pushing 0..1 */
  push: number;
  /** Rider posture −1 (upright) .. 1 (crouch) */
  posture: number;
  /** Seconds since the last whip strike (Infinity if none). */
  sinceWhip: number;
  /** Lateral acceleration (m/s², + = turning left). */
  lateralAccel: number;
}

export interface LegPose {
  /** Shoulder/hip swing (rad, + = forward). */
  upper: number;
  /** Knee/hock flexion (rad, ≥ 0). */
  lower: number;
}

export interface Pose {
  legs: Record<LegId, LegPose>;
  /** Vertical body offset (m). */
  bob: number;
  /** Body pitch (rad, + = nose up). */
  pitch: number;
  /** Body roll (rad) into bends. */
  roll: number;
  /** Neck angle above horizontal (rad). */
  neck: number;
  /** Head angle relative to neck (rad). */
  head: number;
  /** Ear angle (rad): 0 forward, negative pinned back. */
  ears: number;
  /** Tail lift (rad). */
  tail: number;
  jockey: {
    /** Torso pitch forward from upright (rad). */
    torso: number;
    /** Arm reach forward (rad), pumping when pushing. */
    arms: number;
    /** Whip arm raise (rad). */
    whipArm: number;
    /** Lean into the bend (rad). */
    lean: number;
    /** Vertical offset from the saddle (m). */
    lift: number;
  };
}

const TAU = Math.PI * 2;

export function computePose(i: PoseInput): Pose {
  const moving = i.gait !== 'stand' && i.speed > 0.05;
  const stride = Math.min(1.3, Math.max(0.3, i.strideLength / 7));
  const amp = GAIT_AMPLITUDE[i.gait] * stride * (1 - 0.25 * i.fatigue);
  const offsets = GAIT_OFFSETS[i.gait];
  const legs = {} as Record<LegId, LegPose>;
  for (const leg of LEGS) {
    const t = TAU * (i.phase - offsets[leg]);
    const swing = moving ? amp * Math.cos(t) : 0;
    // Flex the joint while the leg swings forward (sin > 0), straight in stance.
    const flex = moving ? (leg.endsWith('H') ? 1.1 : 1.3) * amp * Math.max(0, Math.sin(t)) : 0;
    legs[leg] = { upper: swing, lower: flex };
  }
  const gallopish = i.gait === 'gallop' || i.gait === 'canter';
  const bob = moving ? (gallopish ? 0.07 : 0.04) * stride * Math.sin(TAU * (i.phase - 0.55)) : 0;
  const pitch = moving && gallopish ? 0.05 * stride * Math.sin(TAU * (i.phase - 0.3)) : 0;
  const kakari = 1 - i.composure;
  const neckBase = 0.55 - 0.25 * i.fatigue + 0.3 * kakari - (moving ? 0.1 * Math.min(1, i.speed / 17) : 0);
  const neck = neckBase + (moving ? (0.1 + 0.08 * i.fatigue) * Math.sin(TAU * (i.phase - 0.45)) : 0);
  const head = -0.9 + 0.2 * kakari;
  const whipFresh = Number.isFinite(i.sinceWhip) ? Math.max(0, 1 - i.sinceWhip / 1.2) : 0;
  const ears = -(0.9 * Math.max(i.push, whipFresh) + 0.7 * Math.max(0, kakari - 0.5));
  const tail = 0.2 + 0.6 * Math.min(1, i.speed / 18);
  const crouch = Math.max(0, i.posture, i.push > 0.3 ? 1 : 0);
  const pumping = i.push * 0.35 * Math.sin(TAU * (i.phase - 0.45));
  const whipArm = whipFresh > 0 ? 1.8 * Math.sin(Math.PI * Math.min(1, i.sinceWhip / 0.5)) : 0;
  return {
    legs,
    bob,
    pitch,
    roll: Math.max(-0.12, Math.min(0.12, -0.012 * i.lateralAccel)),
    neck,
    head,
    ears,
    tail,
    jockey: {
      torso: 0.55 + 0.6 * crouch - 0.2 * Math.max(0, -i.posture),
      arms: 0.6 + pumping,
      whipArm,
      lean: Math.max(-0.25, Math.min(0.25, -0.03 * i.lateralAccel)),
      lift: moving ? 0.05 + 0.03 * Math.sin(TAU * (i.phase - 0.1)) : 0,
    },
  };
}
