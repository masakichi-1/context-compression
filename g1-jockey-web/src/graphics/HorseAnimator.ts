import { AnimationMixer, Quaternion, Vector3, type AnimationAction, type AnimationClip, type Bone, type Object3D } from 'three';
import type { HorseGait } from '../core/Types';
import { GAIT_CLIPS, type GaitName } from './models/HorseGaits';

export interface HorseAnimInput {
  gait: HorseGait;
  speed: number;
  /** Stride phase 0..1 from the simulation. */
  phase: number;
  strideLength: number;
  fatigue: number;
  /** 1 − 掛かり */
  composure: number;
  /** Rider pushing 0..1 */
  push: number;
  /** Seconds since the last whip strike. */
  sinceWhip: number;
  /** Forward acceleration (m/s²), for leaning into a change of speed. */
  accel: number;
}

/** Gait weights from speed: continuous blends so a change of gait never pops. */
export function gaitWeights(speed: number): Record<GaitName, number> {
  const s = (a: number, b: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  const walk = s(0.05, 0.8, speed);
  const trot = s(1.8, 2.8, speed);
  const canter = s(5.0, 6.0, speed);
  const gallop = s(8.4, 9.6, speed);
  return {
    stand: 1 - walk,
    walk: walk * (1 - trot),
    trot: trot * (1 - canter),
    canter: canter * (1 - gallop),
    gallop,
  };
}

const LEG_BONE = /^(LF|RF|LH|RH)_/;
const IDENTITY = new Quaternion();

/**
 * Drives one horse's skeleton from the simulation (Phase 8-2). Clip time is
 * set from the stride phase (never advanced on its own), gaits are blended by
 * speed, and fatigue / 掛かり / ears / tail / acceleration are layered on the
 * bones afterwards. Reads simulation values only.
 */
export class HorseAnimator {
  readonly mixer: AnimationMixer;
  private readonly actions = new Map<GaitName, AnimationAction>();
  private readonly legBones: Bone[] = [];
  private readonly b: Map<string, Bone>;
  private readonly pelvisLift: number;
  /** Last clip output of every bone modified after the mixer. */
  private readonly base: [Bone, Quaternion][] = [];
  private readonly pelvis: Bone;
  private readonly pelvisBase: Vector3;

  constructor(object: Object3D, clips: readonly AnimationClip[], bones: Map<string, Bone>) {
    this.pelvisLift = (object.userData.pelvisLift as number | undefined) ?? 0;
    this.mixer = new AnimationMixer(object);
    this.b = bones;
    for (const name of GAIT_CLIPS) {
      const clip = clips.find((c) => c.name === name);
      if (!clip) throw new Error(`horse model: missing gait clip "${name}"`);
      const a = this.mixer.clipAction(clip);
      a.play();
      a.setEffectiveWeight(0);
      this.actions.set(name, a);
    }
    for (const [n, bone] of bones) if (LEG_BONE.test(n)) this.legBones.push(bone);
    // three's PropertyMixer only writes a bone when the clip value changed since
    // the last frame. The layers below modify bones after the mixer, so without
    // this they would accumulate whenever the phase repeats (standing in the
    // gate, a frame rendered twice). Keep the last clip output and restore it.
    const touched = new Set<Bone>(this.legBones);
    for (const n of ADDITIVE_BONES) {
      const bone = bones.get(n);
      if (bone) touched.add(bone);
    }
    for (const bone of touched) this.base.push([bone, bone.quaternion.clone()]);
    this.pelvis = bones.get('pelvis')!;
    this.pelvisBase = this.pelvis.position.clone();
  }

  update(i: HorseAnimInput): Record<GaitName, number> {
    const w = gaitWeights(i.speed);
    for (const [name, a] of this.actions) {
      a.setEffectiveWeight(w[name]);
      a.time = i.phase * a.getClip().duration;
    }
    for (const [bone, q] of this.base) bone.quaternion.copy(q);
    this.pelvis.position.copy(this.pelvisBase);
    this.mixer.update(0);
    for (const [bone, q] of this.base) q.copy(bone.quaternion);
    this.pelvisBase.copy(this.pelvis.position);
    this.pelvis.position.y += this.pelvisLift; // clips set the pelvis; keep this horse's leg-length lift

    // Stride shortening when tired or striding short: pull leg rotations towards rest.
    const shorten = Math.min(0.6, 0.25 * i.fatigue + Math.max(0, (6.6 - i.strideLength) / 6.6) * (w.gallop + w.canter) * 0.5);
    if (shorten > 0) for (const b of this.legBones) b.quaternion.slerp(IDENTITY, shorten);
    // 全力疾走: above ~16.5 m/s the stride opens out further (extrapolating the gallop pose away
    // from rest) and the neck stretches long and low (visual only; the speed is the simulation's)
    const sprint = smoothstepN(16.3, 18, i.speed) * (1 - Math.min(1, i.fatigue * 1.5));
    if (sprint > 0) for (const b of this.legBones) b.quaternion.slerp(IDENTITY, -0.18 * sprint);

    const kakari = 1 - i.composure;
    const neck1 = this.b.get('neck1');
    const neck2 = this.b.get('neck2');
    const head = this.b.get('head');
    const pelvis = this.b.get('pelvis');
    // fatigue lowers the head, 掛かり raises it and tucks the nose; leaning into acceleration
    rotateZ(neck1, -0.14 * i.fatigue + 0.22 * kakari - 0.012 * Math.max(-3, Math.min(3, i.accel)) - 0.07 * sprint);
    rotateZ(neck2, -0.06 * i.fatigue + 0.12 * kakari);
    rotateZ(head, -0.18 * kakari + 0.05 * i.fatigue);
    rotateZ(pelvis, -0.01 * Math.max(-3, Math.min(3, i.accel)));
    // ears: forward when relaxed, back when pushed, whipped or keen
    const whipFresh = Number.isFinite(i.sinceWhip) ? Math.max(0, 1 - i.sinceWhip / 1.2) : 0;
    const back = Math.min(1, Math.max(i.push, whipFresh, Math.max(0, kakari - 0.45) * 1.5));
    rotateZ(this.b.get('earL'), 0.9 * back);
    rotateZ(this.b.get('earR'), 0.9 * back);
    // tail lifts with speed
    rotateZ(this.b.get('tail1'), 0.35 * Math.min(1, i.speed / 17));
    return w;
  }
}

const ADDITIVE_BONES = ['neck1', 'neck2', 'head', 'pelvis', 'earL', 'earR', 'tail1'];

function smoothstepN(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function rotateZ(bone: Bone | undefined, a: number): void {
  if (!bone || a === 0) return;
  bone.rotateZ(a);
}
