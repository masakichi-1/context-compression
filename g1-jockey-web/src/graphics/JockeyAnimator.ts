import { Matrix4, Quaternion, Vector3, type Bone, type Object3D } from 'three';
import type { HorseGait } from '../core/Types';
import { gaitWeights } from './HorseAnimator';
import type { HorseInstance } from './HorseModel';
import type { JockeyInstance } from './JockeyModel';
import { HORSE_POS, neckWarp, reinRing } from './models/HorseModelBuilder';
import { HAND_END, JOCKEY_BONES, JOCKEY_POS, TOE_END } from './models/JockeyModelBuilder';
import type { V3 } from './models/Loft';

/** What the rider is doing, read from the race (never written back). */
export interface RiderAnimInput {
  gait: HorseGait;
  /** Horse speed (m/s). */
  speed: number;
  /** Stride phase of the simulation (0..1), the same the horse animation uses. */
  phase: number;
  /** Horse fatigue 0..1 and composure 0..1 (1 = settled). */
  fatigue: number;
  composure: number;
  /** Rider inputs applied last tick: 追い 0..1, 抑え (rein tension) 0..1, 姿勢 −1 upright .. 1 crouch. */
  push: number;
  restrain: number;
  posture: number;
  /** Seconds since the last whip strike (Infinity = never) and its side. */
  sinceWhip: number;
  whipSide: 'left' | 'right';
  /** Seconds since the last 見せムチ (Infinity = never). */
  sinceShowWhip: number;
  /** Longitudinal acceleration (m/s²) and lateral acceleration (m/s², same sign as AnimationController). */
  accel: number;
  lateralAccel: number;
  /** Past the post: seconds since, and whether this horse won. */
  finished: boolean;
  sinceFinish: number;
  won: boolean;
  /** Metres to the finish. */
  remaining: number;
}

/** Weights of the riding animations this frame (0..1), exposed for tests and the HUD. */
export interface RiderModes {
  /** 静止 / walking: sitting in the saddle. */
  seated: number;
  /** 通常騎乗: racing crouch over the withers. */
  crouch: number;
  /** 折り合いをつける */
  settle: number;
  /** 手綱を引く */
  pull: number;
  /** 馬を促す */
  urge: number;
  /** 追い動作 */
  drive: number;
  /** ゴール前の追い込み */
  finishDrive: number;
  /** ムチ (strike in progress) */
  whip: number;
  /** 見せムチ */
  showWhip: number;
  /** ゴール後 */
  post: number;
  /** 勝利のガッツポーズ */
  celebrate: number;
  /** 疲労した馬に合わせた騎乗 */
  tiredHorse: number;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

export function riderModes(i: RiderAnimInput): RiderModes {
  const gw = gaitWeights(i.speed);
  const moving = smooth(0.4, 2.5, i.speed);
  const crouch = clamp(gw.gallop + 0.85 * gw.canter + 0.45 * gw.trot + 0.05 * gw.walk, 0, 1);
  const post = i.finished ? smooth(0.2, 2.2, i.sinceFinish) : 0;
  const racing = moving * (1 - post);
  const pull = racing * smooth(0.35, 0.85, i.restrain);
  const settle = racing * (1 - pull) * smooth(0.04, 0.25, i.restrain) * smooth(0.05, 0.4, 1 - i.composure);
  const drive = racing * smooth(0.35, 0.75, i.push);
  const urge = racing * smooth(0.02, 0.25, i.push) * (1 - drive);
  const finishDrive = drive * (1 - smooth(120, 320, i.remaining)) * (i.finished ? 0 : 1);
  const whip = Number.isFinite(i.sinceWhip) && i.sinceWhip < WHIP_TIME ? 1 : 0;
  const showWhip = Number.isFinite(i.sinceShowWhip) && i.sinceShowWhip < SHOW_TIME ? 1 : 0;
  const celebrate = i.finished && i.won ? smooth(0.8, 1.3, i.sinceFinish) * (1 - smooth(4, 4.6, i.sinceFinish)) : 0;
  return { seated: 1 - crouch, crouch, settle, pull, urge, drive, finishDrive, whip, showWhip, post, celebrate, tiredHorse: racing * smooth(0.3, 0.8, i.fatigue) };
}

const WHIP_TIME = 0.55;
const SHOW_TIME = 0.8;
const CREST: V3 = [0.77, 0.64, 0];

interface Pose {
  /** Hip (pelvis bone) position, saddle space (m): forward, up. */
  hipX: number;
  hipY: number;
  /** Torso pitch forward from upright (rad). */
  pitch: number;
  /** Hand (fist) position, horse bind space, and |z|. */
  hand: V3;
  /** 0 = hands fixed to the withers, 1 = follow the neck (and the head's nod). */
  follow: number;
  /** Pumping amplitude along the crest (m). */
  pump: number;
}

const SEATED: Pose = { hipX: -0.1, hipY: 0.11, pitch: 0.25, hand: [0.46, 1.88, 0.1], follow: 0.3, pump: 0 };
const CROUCH: Pose = { hipX: -0.12, hipY: 0.24, pitch: 1.42, hand: [0.79, 2.02, 0.1], follow: 0.75, pump: 0 };

function mixPose(a: Pose, b: Pose, t: number): Pose {
  const l = (x: number, y: number) => x + (y - x) * t;
  return { hipX: l(a.hipX, b.hipX), hipY: l(a.hipY, b.hipY), pitch: l(a.pitch, b.pitch), hand: [l(a.hand[0], b.hand[0]), l(a.hand[1], b.hand[1]), l(a.hand[2], b.hand[2])], follow: l(a.follow, b.follow), pump: l(a.pump, b.pump) };
}

/** Blend of the riding animations for these weights (pure). */
export function riderPose(i: RiderAnimInput, m: RiderModes): Pose {
  let p = mixPose(SEATED, CROUCH, m.crouch);
  const crouchy = m.crouch * (1 - m.post);
  // 姿勢 input: lower or more upright
  p.pitch += 0.12 * clamp(i.posture, -1, 1) * crouchy;
  p.hipY -= 0.04 * clamp(i.posture, -1, 1) * crouchy;
  p = mixPose(p, { ...p, pitch: p.pitch - 0.14, hipY: p.hipY - 0.04, hand: [0.76, 1.98, 0.095], follow: 0.25 }, m.settle);
  p = mixPose(p, { hipX: -0.17, hipY: 0.24, pitch: 0.6, hand: [0.64, 2.05, 0.12], follow: 0, pump: 0 }, m.pull);
  p.pump += 0.05 * m.urge;
  p = mixPose(p, { ...p, pitch: p.pitch + 0.08, hipY: p.hipY - 0.03, hipX: p.hipX + 0.02, hand: [0.82, 2.04, 0.1], follow: 0.9, pump: 0.12 }, m.drive);
  p = mixPose(p, { ...p, pitch: p.pitch + 0.08, hipY: p.hipY - 0.03, pump: 0.16 }, m.finishDrive);
  // a tired horse: the rider gets lower and works harder with shorter strokes
  p.pitch += 0.06 * m.tiredHorse;
  p.hipY -= 0.025 * m.tiredHorse;
  p.pump *= 1 + 0.35 * m.tiredHorse;
  // after the post: stand up in the irons, sit back, hands low
  p = mixPose(p, { hipX: -0.12, hipY: 0.27, pitch: 0.4, hand: [0.58, 1.95, 0.11], follow: 0.3, pump: 0 }, m.post);
  // shift with acceleration (weight forward when quickening, back when slowing)
  const a = clamp(i.accel, -4, 4) * (1 - m.post);
  p.hipX += 0.01 * a;
  p.pitch += 0.025 * a;
  return p;
}

// Temporaries: a pool reset at the start of every update (no per-frame allocation).
const pool: Vector3[] = [];
let used = 0;
const v = (): Vector3 => (pool[used] ??= new Vector3(), pool[used++]!);
const q = () => new Quaternion();
const _p = new Vector3();
const _s = new Vector3();
/** World position / rotation straight from matrixWorld (callers keep matrices current; no ancestor walk). */
const wp = (o: Object3D, out: Vector3) => out.setFromMatrixPosition(o.matrixWorld);
const wq = (o: Object3D, out: Quaternion) => (o.matrixWorld.decompose(_p, out, _s), out);

/**
 * Drives a jockey on a horse (Phase 8-3/8-4). Stateless per frame: every bone
 * is recomputed from the rider/horse state and the horse's current bones, so
 * nothing accumulates over a long race. Reads the horse, writes only the
 * jockey's bones and the horse's rein bones (visual), never the simulation.
 *
 *  - the jockey hangs from the horse's `saddle` bone; the hips are placed in
 *    saddle space, partly absorbing the horse's bob and back pitch;
 *  - feet on the `stirrupL/R` bones and hands on the reins by two-bone IK;
 *  - the reins (`reinL/R` bones) end in the fists, or in the other fist while
 *    one hand uses the whip.
 */
export class JockeyAnimator {
  modes!: RiderModes;
  private readonly hb: Map<string, Bone>;
  private readonly jb: Map<string, Bone>;
  private readonly bindPos = new Map<Bone, Vector3>();
  private readonly restSaddleY: number;
  private holder: 'left' | 'right' = 'right';
  private readonly stirrupRest = new Map<string, Vector3>();
  private readonly len: Record<string, number> = {};
  // long-lived scratch (not from the per-frame pool, which is reused every update)
  private readonly t = { a: new Vector3(), b: new Vector3(), c: new Vector3(), d: new Vector3(), e: new Vector3(), f: new Vector3(), g: new Vector3(), q1: q(), q2: q(), m: new Matrix4() };

  constructor(
    readonly horse: HorseInstance,
    readonly jockey: JockeyInstance,
  ) {
    this.hb = horse.bones;
    this.jb = jockey.bones;
    for (const [n] of JOCKEY_BONES) this.bindPos.set(this.jb.get(n)!, this.jb.get(n)!.position.clone());
    const P = JOCKEY_POS;
    const dist = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    for (const s of ['L', 'R']) {
      this.len[`thigh_${s}`] = dist(P[`thigh_${s}`]!, P[`shin_${s}`]!);
      this.len[`shin_${s}`] = dist(P[`shin_${s}`]!, P[`foot_${s}`]!);
      this.len[`upperArm_${s}`] = dist(P[`upperArm_${s}`]!, P[`forearm_${s}`]!);
      this.len[`forearm_${s}`] = dist(P[`forearm_${s}`]!, P[`hand_${s}`]!);
    }
    for (const S of ['L', 'R']) this.stirrupRest.set(S, this.hb.get(`stirrup${S}`)!.position.clone());
    const saddle = this.hb.get('saddle')!;
    saddle.add(jockey.object);
    horse.object.updateMatrixWorld(true);
    this.restSaddleY = this.saddleInHorse().y;
  }

  /** Saddle bone position in horse object space. */
  private saddleInHorse(): Vector3 {
    const o = this.horse.object;
    return o.worldToLocal(wp(this.hb.get('saddle')!, this.t.g));
  }

  /** A point given in horse bind space, carried by a horse bone's current transform. */
  private viaBone(bone: string, design: V3, out: Vector3): Vector3 {
    // targets are authored in the horse's design space, like its parts
    const p = neckWarp(design);
    const b = HORSE_POS[bone]!;
    return out.set(p[0] - b[0], p[1] - b[1], p[2] - b[2]).applyMatrix4(this.hb.get(bone)!.matrixWorld);
  }

  update(i: RiderAnimInput): RiderModes {
    used = 0;
    const m = riderModes(i);
    this.modes = m;
    const pose = riderPose(i, m);
    const horse = this.horse.object;
    horse.updateMatrixWorld(true);
    const size = horse.scale.x;
    const jo = this.jockey.object;

    // --- reset to bind: nothing carries over from the previous frame ---
    for (const [b, p] of this.bindPos) {
      b.position.copy(p);
      b.quaternion.identity();
    }

    // --- jockey frame on the saddle: keep human size; absorb part of the back pitch ---
    const sq = wq(this.hb.get('saddle')!, this.t.q1);
    const hq = wq(horse, this.t.q2).invert().multiply(sq);
    const backPitch = 2 * Math.atan2(hq.z, hq.w);
    const moving = smooth(0.4, 2.5, i.speed);
    jo.position.set(0, 0, 0);
    jo.scale.setScalar(1 / size);
    jo.quaternion.setFromAxisAngle(Z, -0.75 * backPitch * moving);

    // --- hips: saddle space, legs absorb ~60 % of the horse's bob ---
    const bob = (this.saddleInHorse().y - this.restSaddleY) * size;
    const hips = this.jb.get('hips')!;
    hips.position.set(pose.hipX, pose.hipY - 0.6 * bob * moving, 0);
    const lean = clamp(-0.03 * i.lateralAccel, -0.25, 0.25) * moving;
    // pitch spread down the spine; drive pumps the upper body with the stride
    const pumpPhase = Math.sin(2 * Math.PI * (i.phase - 0.45));
    const torsoPump = (0.035 * m.urge + 0.07 * m.drive + 0.03 * m.finishDrive) * pumpPhase;
    hips.quaternion.setFromAxisAngle(X, lean).multiply(this.t.q1.setFromAxisAngle(Z, -0.55 * pose.pitch));
    this.jb.get('spine1')!.quaternion.setFromAxisAngle(Z, -0.2 * pose.pitch - 0.3 * torsoPump);
    this.jb.get('spine2')!.quaternion.setFromAxisAngle(Z, -0.15 * pose.pitch - 0.4 * torsoPump);
    this.jb.get('chest')!.quaternion.setFromAxisAngle(Z, -0.1 * pose.pitch - 0.3 * torsoPump);
    // eyes on the track: the neck and head undo most of the torso pitch, shared between the
    // neck base and the head joint so neither folds the collar
    // (capped: in the deepest crouch the rider looks a little lower rather than folding the neck)
    const lookUp = Math.min(1.0, Math.max(0, pose.pitch - 0.45 + 0.8 * torsoPump));
    const lookAround = m.post * 0.35 * Math.sin(0.9 * i.sinceFinish);
    this.jb.get('neck')!.quaternion.setFromAxisAngle(Z, 0.45 * lookUp);
    this.jb.get('head')!.quaternion.setFromAxisAngle(Z, 0.55 * lookUp).premultiply(this.t.q1.setFromAxisAngle(Y, lookAround));
    jo.updateMatrixWorld(true);

    // horse frame axes (world): forward, up, left
    const sw = this.hb.get('saddle')!.matrixWorld;
    const fwd = this.t.a.setFromMatrixColumn(sw, 0).normalize();
    const up = this.t.b.setFromMatrixColumn(sw, 1).normalize();
    const left = this.t.c.setFromMatrixColumn(sw, 2).normalize();

    // --- the irons swing a little on their leathers with the stride and with speed changes ---
    for (const S of ['L', 'R'] as const) {
      const b = this.hb.get(`stirrup${S}`)!;
      const swing = moving * (0.018 * Math.sin(2 * Math.PI * (i.phase - 0.15)) - 0.006 * clamp(i.accel, -3, 3));
      b.position.copy(this.stirrupRest.get(S)!).add(this.t.d.set(swing, 0, 0));
      b.updateMatrixWorld(true);
    }

    // --- feet in the irons ---
    for (const [S, side] of [['L', 1], ['R', -1]] as const) {
      const tread = wp(this.hb.get(`stirrup${S}`)!, v());
      const ball = tread.addScaledVector(up, 0.016);
      // foot nearly level, heel a little down, toe turned slightly out
      const footDir = v().copy(fwd).multiplyScalar(Math.cos(-0.12)).addScaledVector(up, Math.sin(-0.12)).addScaledVector(left, side * 0.12).normalize();
      const footLen = Math.hypot(JOCKEY_POS.toe_L![0] - JOCKEY_POS.foot_L![0], JOCKEY_POS.toe_L![1] - JOCKEY_POS.foot_L![1]);
      const ankle = v().copy(ball).addScaledVector(footDir, -footLen);
      const hipJoint = wp(this.jb.get(`thigh_${S}`)!, v());
      const pole = v().copy(hipJoint).addScaledVector(fwd, 0.6).addScaledVector(left, side * 0.08).addScaledVector(up, 0.05);
      this.twoBone(`thigh_${S}`, `shin_${S}`, `foot_${S}`, ankle, pole);
      this.aimChild(this.jb.get(`foot_${S}`)!, wp(this.jb.get(`toe_${S}`)!, v()), ball);
      // toe tip along the foot
      this.aimChild(this.jb.get(`toe_${S}`)!, this.boneTip(`toe_${S}`, TOE_END, side), v().copy(ball).addScaledVector(footDir, 0.07));
    }

    // --- hands ---
    const crest = v().set(CREST[0], CREST[1], CREST[2]).transformDirection(this.hb.get('withers')!.matrixWorld);
    const pump = pose.pump * pumpPhase;
    const grips: Record<'L' | 'R', Vector3> = { L: v(), R: v() };
    const restGrip: Record<'L' | 'R', Vector3> = { L: v(), R: v() };
    for (const [S, side] of [['L', 1], ['R', -1]] as const) {
      const p: V3 = [pose.hand[0], pose.hand[1], side * pose.hand[2]];
      const onWithers = this.viaBone('withers', p, v());
      const onNeck = this.viaBone('neck1', p, v());
      grips[S].copy(onWithers).lerp(onNeck, pose.follow);
      restGrip[S].copy(grips[S]);
      grips[S].addScaledVector(crest, pump);
    }
    if (m.whip) this.holder = i.whipSide;
    const hs = this.holder === 'left' ? 'L' : 'R';
    const hsSide = hs === 'L' ? 1 : -1;
    const shoulder = wp(this.jb.get(`upperArm_${hs}`)!, v());
    const hipW = wp(hips, v());
    const handGoal = v().copy(grips[hs]);
    const whipDir = v().copy(fwd).multiplyScalar(-0.55).addScaledVector(up, -0.8).addScaledVector(left, hsSide * 0.28);
    const idleDir = v().copy(whipDir);
    let away = 0;
    if (m.whip) {
      const t = i.sinceWhip;
      const raised = v().copy(shoulder).addScaledVector(fwd, -0.05).addScaledVector(up, 0.36).addScaledVector(left, hsSide * 0.22);
      const hit = v().copy(hipW).addScaledVector(fwd, -0.28).addScaledVector(up, -0.04).addScaledVector(left, hsSide * 0.36);
      const dUp = v().copy(fwd).multiplyScalar(-0.35).addScaledVector(up, 0.9).addScaledVector(left, hsSide * 0.2);
      const dHit = v().copy(fwd).multiplyScalar(-0.72).addScaledVector(up, -0.68);
      const e = (x: number) => smooth(0, 1, x);
      if (t < 0.12) {
        handGoal.lerp(raised, e(t / 0.12));
        whipDir.lerp(dUp, e(t / 0.12));
      } else if (t < 0.22) {
        handGoal.copy(raised).lerp(hit, e((t - 0.12) / 0.1));
        whipDir.copy(dUp).lerp(dHit, e((t - 0.12) / 0.1));
      } else {
        const k = e((t - 0.22) / (WHIP_TIME - 0.22));
        handGoal.copy(hit).lerp(grips[hs], k);
        whipDir.copy(dHit).lerp(idleDir, k);
      }
      away = 1 - smooth(0.4, WHIP_TIME, t);
    } else if (m.showWhip) {
      // 見せムチ: the whip shown beside the horse's eye, flicked twice
      const t = i.sinceShowWhip;
      const k = smooth(0, 0.15, t) * (1 - smooth(SHOW_TIME - 0.2, SHOW_TIME, t));
      const shown = this.viaBone('neck2', [1.02, 2.12, hsSide * 0.32], v());
      handGoal.lerp(shown, k);
      whipDir.lerp(v().copy(fwd).multiplyScalar(0.7).addScaledVector(up, -0.45 + 0.25 * Math.sin(t * 22)).addScaledVector(left, hsSide * 0.15), k);
      away = k;
    } else if (m.celebrate > 0) {
      const raised = v().copy(shoulder).addScaledVector(fwd, 0.08).addScaledVector(up, 0.5).addScaledVector(left, hsSide * 0.08);
      handGoal.lerp(raised, m.celebrate);
      whipDir.lerp(v().copy(up).addScaledVector(fwd, -0.2), m.celebrate);
      away = m.celebrate;
    }
    for (const [S, side] of [['L', 1], ['R', -1]] as const) {
      const goal = S === hs ? handGoal : grips[S];
      // fist knuckles forward-down along the neck
      const handDir = v().copy(fwd).addScaledVector(up, -0.75).addScaledVector(left, -side * 0.15).normalize();
      if (S === hs && away > 0) handDir.lerp(v().copy(whipDir).normalize(), away).normalize();
      const wrist = v().copy(goal).addScaledVector(handDir, -0.045);
      this.shrug(S, wrist);
      const sh = wp(this.jb.get(`upperArm_${S}`)!, v());
      const pole = v().copy(sh).addScaledVector(fwd, -0.15).addScaledVector(left, side * 0.4).addScaledVector(up, 0.05);
      this.twoBone(`upperArm_${S}`, `forearm_${S}`, `hand_${S}`, wrist, pole);
      this.aimChild(this.jb.get(`hand_${S}`)!, this.boneTip(`hand_${S}`, HAND_END, side), v().copy(wp(this.jb.get(`hand_${S}`)!, v())).addScaledVector(handDir, 0.085));
    }

    // --- whip in the holding fist ---
    const fist = this.fist(hs, v());
    const whip = this.jb.get('whip')!;
    const root = this.jb.get('root')!;
    whip.position.copy(root.worldToLocal(v().copy(fist)));
    const wqWhip = this.t.q1.setFromUnitVectors(DOWN, whipDir.normalize());
    whip.quaternion.copy(wq(root, this.t.q2).invert().multiply(wqWhip));
    whip.updateMatrixWorld(true);

    // --- reins: from the bit ring into the fist (both in one fist while the other hand is away),
    // hanging with the slack there is: taut when held or pulled, looping when the hands go forward ---
    const withers = this.hb.get('withers')!;
    const bit = this.hb.get('bit')!;
    const bitPos = HORSE_POS.bit!;
    for (const S of ['L', 'R'] as const) {
      const side = S === 'L' ? 1 : -1;
      const own = this.fist(S, v());
      if (S === hs && away > 0) own.lerp(this.fist(S === 'L' ? 'R' : 'L', v()).addScaledVector(left, side * 0.02), away);
      const ringB = reinRing(side);
      const ring = v().set(ringB[0] - bitPos[0], ringB[1] - bitPos[1], ringB[2] - bitPos[2]).applyMatrix4(bit.matrixWorld);
      const chord = v().subVectors(own, ring);
      const D = chord.length();
      // slack: a little contact when riding, more sitting quietly; hands pushed forward of their
      // place give rein; holding takes it up
      const D0 = restGrip[S].distanceTo(ring);
      const slack = Math.max(0, (0.03 + 0.09 * m.seated + 0.07 * m.post) * (1 - m.pull) * (1 - 0.6 * i.restrain) + (D0 - D) + 0.05 * away);
      const sag = Math.sqrt((3 * D * slack) / 8);
      const droop = v().copy(up).multiplyScalar(-1).addScaledVector(left, side * 0.45).normalize();
      ['1', '2', '3'].forEach((k, j) => {
        const t = (j + 1) / 4;
        const p = v().copy(ring).addScaledVector(chord, t).addScaledVector(droop, 4 * sag * t * (1 - t));
        this.hb.get(`rein${S}${k}`)!.position.copy(withers.worldToLocal(p));
      });
      const rein = this.hb.get(`rein${S}`)!;
      rein.position.copy(withers.worldToLocal(own));
      rein.quaternion.identity();
    }
    // rein bones changed after the horse's update: refresh their matrices for skinning
    withers.updateMatrixWorld(true);
    return m;
  }

  /**
   * Shoulder girdle: the clavicle takes close to half of the arm's swing towards
   * the hand (protraction/elevation), as a real shoulder does, so the upper
   * arm alone does not fold the sleeve at the shoulder.
   */
  private shrug(S: 'L' | 'R', wrist: Vector3): void {
    const clav = this.jb.get(`clavicle_${S}`)!;
    const arm = v().setFromMatrixPosition(this.jb.get(`upperArm_${S}`)!.matrixWorld);
    const elbow = v().setFromMatrixPosition(this.jb.get(`forearm_${S}`)!.matrixWorld);
    const from = elbow.sub(arm).normalize();
    const reach = v().subVectors(wrist, arm);
    // the further the hand reaches, the more the shoulder comes forward with it
    const share = 0.45 + 0.25 * smooth(0.38, 0.52, reach.length());
    const part = this.t.q1.setFromUnitVectors(from, reach.normalize());
    part.slerp(IDENTITY_Q, 1 - share);
    const world = wq(clav, this.t.q2).premultiply(part);
    clav.quaternion.copy(wq(clav.parent as Object3D, v4q).invert().multiply(world));
    clav.updateMatrixWorld(true);
  }

  /** Centre of a fist (where the rein runs through), world space. */
  fist(S: 'L' | 'R', out: Vector3): Vector3 {
    const side = S === 'L' ? 1 : -1;
    const h = JOCKEY_POS[`hand_${S}`]!;
    const e: V3 = [HAND_END[0], HAND_END[1], HAND_END[2] * side];
    return out.set(0.5 * (e[0] - h[0]), 0.5 * (e[1] - h[1]), 0.5 * (e[2] - h[2])).applyMatrix4(this.jb.get(`hand_${S}`)!.matrixWorld);
  }

  /** World position of a point given in jockey bind space, carried by a bone. */
  private boneTip(bone: string, p: V3, side: number): Vector3 {
    const b = JOCKEY_POS[bone]!;
    return v().set(p[0] - b[0], p[1] - b[1], p[2] * side - b[2]).applyMatrix4(this.jb.get(bone)!.matrixWorld);
  }

  /** Rotate `bone` so a point it carries (now at `from`) moves towards `to`. */
  private aimChild(bone: Bone, from: Vector3, to: Vector3): void {
    const { e, f, q1, q2 } = this.t;
    const o = e.setFromMatrixPosition(bone.matrixWorld);
    const a = v().subVectors(from, o).normalize();
    const b = f.subVectors(to, o).normalize();
    if (a.lengthSq() < 1e-12 || b.lengthSq() < 1e-12) return;
    const dq = q1.setFromUnitVectors(a, b);
    const world = wq(bone, q2).premultiply(dq);
    const parentQ = wq(bone.parent as Object3D, v4q).invert();
    bone.quaternion.copy(parentQ.multiply(world));
    bone.updateMatrixWorld(true);
  }

  /** Two-bone IK: the end joint of a→b→c reaches `target`, the middle joint bends towards `pole`. */
  private twoBone(a: string, b: string, c: string, target: Vector3, pole: Vector3): void {
    const A = this.jb.get(a)!;
    const B = this.jb.get(b)!;
    const C = this.jb.get(c)!;
    const l1 = this.len[a]!;
    const l2 = this.len[b]!;
    const pa = v().setFromMatrixPosition(A.matrixWorld);
    const toT = v().subVectors(target, pa);
    const d = clamp(toT.length(), Math.abs(l1 - l2) + 1e-4, l1 + l2 - 1e-4);
    const n = toT.normalize();
    const cosA = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
    const pp = v().subVectors(pole, pa);
    const perp = pp.addScaledVector(n, -pp.dot(n)).normalize();
    const mid = v().copy(pa).addScaledVector(n, l1 * cosA).addScaledVector(perp, l1 * Math.sqrt(1 - cosA * cosA));
    this.aimChild(A, v().setFromMatrixPosition(B.matrixWorld), mid);
    this.aimChild(B, v().setFromMatrixPosition(C.matrixWorld), v().copy(pa).addScaledVector(n, d));
  }
}

const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);
const DOWN = new Vector3(0, -1, 0);
const v4q = new Quaternion();
const IDENTITY_Q = new Quaternion();
