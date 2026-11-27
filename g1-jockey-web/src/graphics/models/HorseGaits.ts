import { AnimationClip, Euler, Quaternion, QuaternionKeyframeTrack, VectorKeyframeTrack } from 'three';
import { GAIT_OFFSETS, type LegId } from '../AnimationController';
import { HORSE_BONES, legJointNames } from './HorseModelBuilder';

/**
 * Gait clips for the original horse (Phase 8-2), baked into the GLB.
 * Each clip is exactly ONE stride (duration 1 s): at runtime the clip time is
 * set from the simulation's stride phase, so the legs, the rhythm judgement and
 * the hoofbeat sounds share one clock. Footfall offsets are the same as
 * GAIT_OFFSETS (a hoof strikes when the stride phase reaches its offset).
 */
export type GaitName = 'stand' | 'walk' | 'trot' | 'canter' | 'gallop';
export const GAIT_CLIPS: readonly GaitName[] = ['stand', 'walk', 'trot', 'canter', 'gallop'];

interface GaitShape {
  /** Upper-limb swing amplitude (rad). */
  amp: number;
  /** Fraction of the stride the hoof is on the ground. */
  stance: number;
  /** Joint flexion during the swing (rad scale). */
  flex: number;
  /** Body bobs per stride and amplitude (m). */
  bobs: number;
  bob: number;
  /** Neck nod amplitude (rad) and nods per stride. */
  nod: number;
  nods: number;
  /** Back flexion (rad), gallop only. */
  back: number;
}

const SHAPES: Record<Exclude<GaitName, 'stand'>, GaitShape> = {
  walk: { amp: 0.3, stance: 0.62, flex: 0.55, bobs: 2, bob: 0.015, nod: 0.06, nods: 2, back: 0 },
  trot: { amp: 0.38, stance: 0.45, flex: 0.85, bobs: 2, bob: 0.035, nod: 0.03, nods: 2, back: 0.01 },
  canter: { amp: 0.5, stance: 0.38, flex: 1.0, bobs: 1, bob: 0.05, nod: 0.09, nods: 1, back: 0.04 },
  gallop: { amp: 0.66, stance: 0.3, flex: 1.15, bobs: 1, bob: 0.07, nod: 0.12, nods: 1, back: 0.07 },
};

const SAMPLES = 24;
const TAU = Math.PI * 2;
const smooth = (x: number) => x * x * (3 - 2 * x);

/** Joint angles (about Z, rad) of one leg at leg phase φ (0 = hoof strike). */
export function legAngles(fore: boolean, phi: number, g: GaitShape): number[] {
  const p = ((phi % 1) + 1) % 1;
  let swing: number;
  let flex = 0;
  if (p < g.stance) {
    swing = g.amp * (1 - 2 * (p / g.stance)); // forward → back while on the ground
  } else {
    const t = (p - g.stance) / (1 - g.stance);
    swing = -g.amp + 2 * g.amp * smooth(t);
    flex = Math.sin(Math.PI * t) * g.flex;
  }
  // [upper, 2nd, 3rd, fetlock, hoof]
  return fore
    ? [swing, 0.35 * flex, -1.35 * flex, -0.8 * flex, 0.35 * flex]
    : [swing, -0.3 * flex, 1.05 * flex, -0.85 * flex, 0.35 * flex];
}

function zQuat(a: number, roll = 0): number[] {
  const q = new Quaternion().setFromEuler(new Euler(roll, 0, a));
  return [q.x, q.y, q.z, q.w];
}

export function horseGaitClips(): AnimationClip[] {
  const times = Array.from({ length: SAMPLES + 1 }, (_, i) => i / SAMPLES);
  const rest = Object.fromEntries(HORSE_BONES.map(([n, parent, p]) => {
    const pp = parent ? HORSE_BONES.find(([m]) => m === parent)![2] : [0, 0, 0];
    return [n, [p[0] - pp[0]!, p[1] - pp[1]!, p[2] - pp[2]!]];
  })) as Record<string, number[]>;
  const clips: AnimationClip[] = [];
  for (const gait of GAIT_CLIPS) {
    const tracks: (QuaternionKeyframeTrack | VectorKeyframeTrack)[] = [];
    if (gait === 'stand') {
      // A standing horse: still legs, slow breathing, idle tail.
      for (const leg of ['LF', 'RF', 'LH', 'RH'] as LegId[]) {
        for (const j of legJointNames(leg)) tracks.push(new QuaternionKeyframeTrack(`${j}.quaternion`, [0, 1], [...zQuat(0), ...zQuat(0)]));
      }
      tracks.push(new VectorKeyframeTrack('pelvis.position', times, times.flatMap((t) => [rest.pelvis![0]!, rest.pelvis![1]! + 0.004 * Math.sin(TAU * t), 0])));
      tracks.push(new QuaternionKeyframeTrack('tail2.quaternion', times, times.flatMap((t) => zQuat(0, 0.06 * Math.sin(TAU * t)))));
      clips.push(new AnimationClip(gait, 1, tracks));
      continue;
    }
    const g = SHAPES[gait];
    const off = GAIT_OFFSETS[gait];
    for (const leg of ['LF', 'RF', 'LH', 'RH'] as LegId[]) {
      const fore = leg.endsWith('F');
      const names = legJointNames(leg);
      const angles = times.map((t) => legAngles(fore, t - off[leg], g));
      names.forEach((n, k) => tracks.push(new QuaternionKeyframeTrack(`${n}.quaternion`, times, angles.flatMap((a) => zQuat(a[k]!)))));
    }
    const bob = (t: number) => g.bob * Math.sin(TAU * g.bobs * (t - 0.55));
    tracks.push(new VectorKeyframeTrack('pelvis.position', times, times.flatMap((t) => [rest.pelvis![0]!, rest.pelvis![1]! + bob(t), 0])));
    tracks.push(new QuaternionKeyframeTrack('pelvis.quaternion', times, times.flatMap((t) => zQuat(0.6 * g.back * Math.sin(TAU * (t - 0.25))))));
    tracks.push(new QuaternionKeyframeTrack('withers.quaternion', times, times.flatMap((t) => zQuat(-g.back * Math.sin(TAU * (t - 0.25))))));
    tracks.push(new QuaternionKeyframeTrack('neck1.quaternion', times, times.flatMap((t) => zQuat(-g.nod * Math.sin(TAU * g.nods * (t - 0.45))))));
    tracks.push(new QuaternionKeyframeTrack('head.quaternion', times, times.flatMap((t) => zQuat(0.5 * g.nod * Math.sin(TAU * g.nods * (t - 0.45))))));
    tracks.push(new QuaternionKeyframeTrack('tail1.quaternion', times, times.flatMap((t) => zQuat(0.1 * Math.sin(TAU * (t - 0.3))))));
    tracks.push(new QuaternionKeyframeTrack('tail2.quaternion', times, times.flatMap((t) => zQuat(0.12 * Math.sin(TAU * (t - 0.4))))));
    clips.push(new AnimationClip(gait, 1, tracks));
  }
  return clips;
}
