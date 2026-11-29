import type { PhysicsConfig } from '../config/PhysicsConfig';
import { LeadLegModel } from './LeadLegModel';
import type { HorseMotorCommand, HorseRaceState } from '../core/Types';
import { normalizeAbility } from '../horse/HorseAttributes';
import type { HorseData, HorseRaceDay } from '../horse/HorseEntity';
import type { RaceCourse } from '../racing/RaceCourse';
import { FatigueModel } from './FatigueModel';
import { GaitModel } from './GaitModel';
import { deriveProfile, type HorseProfile } from './HorseProfile';
import { StaminaModel } from './StaminaModel';
import {
  slopeAccelPenalty,
  slopeCostFactor,
  slopeSpeedFactor,
  terrainFor,
  type TerrainFactors,
} from './TerrainModel';
import { TurningModel } from './TurningModel';

/** Per-step values useful for tests, telemetry and (later) the 手応え evaluation. */
export interface PhysicsDiagnostics {
  speedCap: number;
  availableAccel: number;
  drainRate: number;
  equivalentSpeed: number;
  corneringLoad: number;
  grade: number;
}

/**
 * Locomotion integrator for one horse (spec §4).
 * Input: a HorseMotorCommand. Output: the mutated HorseRaceState.
 * No randomness, no rendering, no knowledge of other horses (contact/drafting are Phase 3).
 */
export class HorsePhysics {
  readonly profile: HorseProfile;
  readonly gait: GaitModel;
  readonly stamina: StaminaModel;
  readonly fatigue: FatigueModel;
  readonly turning: TurningModel;
  readonly terrain: TerrainFactors;
  readonly leadLeg: LeadLegModel;

  constructor(
    readonly horse: HorseData,
    readonly day: HorseRaceDay,
    readonly course: RaceCourse,
    readonly cfg: PhysicsConfig,
  ) {
    this.profile = deriveProfile(horse, day, cfg);
    this.gait = new GaitModel(this.profile, cfg);
    this.stamina = new StaminaModel(this.profile, cfg);
    this.fatigue = new FatigueModel(this.profile, cfg);
    this.turning = new TurningModel(this.profile, cfg);
    this.leadLeg = new LeadLegModel(course.data.direction === 'left' ? 'left' : 'right', (normalizeAbility(horse.abilities.balance) + normalizeAbility(horse.abilities.handling)) / 2);
    this.terrain = terrainFor(course.surface, course.going, this.profile, course.data.grass);
  }

  createInitialState(lane: number, progress = 0): HorseRaceState {
    const pose = this.course.worldPose(progress, lane);
    return {
      id: this.horse.id,
      position: pose.position,
      velocity: { x: 0, y: 0, z: 0 },
      acceleration: { x: 0, y: 0, z: 0 },
      speed: 0,
      strideLength: 0,
      strideFrequency: 0,
      stamina: 1,
      fatigue: 0,
      condition: this.day.condition,
      temperament: this.horse.abilities.temperament / 100,
      motivation: this.day.motivation,
      balance: 1,
      gait: 'stand',
      raceState: 'preRace',
      lane: this.clampLane(lane),
      courseProgress: progress,
      targetSpeed: 0,
      currentEffort: 0,
      isBlocked: false,
      isOvertaking: false,
      lateralVelocity: 0,
      distanceTravelled: 0,
      heading: pose.heading,
      corneringLoad: 0,
      composure: 1,
      handFeel: 1,
      focus: 1,
      lead: this.leadLeg.lead,
      leadChanging: false,
    };
  }

  private clampLane(lane: number): number {
    const c = this.cfg.railClearance;
    return Math.min(this.course.width - c, Math.max(c, lane));
  }

  /** Speed cap for the current state, before the effort command is applied. */
  speedCap(
    state: HorseRaceState,
    curvature: number,
    grade: number,
    gripMultiplier = 1,
  ): { cap: number; turnLoad: number; drift: number } {
    const balMul = this.fatigue.balanceMultiplier(state.fatigue) * gripMultiplier;
    let cap = this.gait.topSpeed(state.fatigue) * this.terrain.speed * slopeSpeedFactor(grade, this.profile, this.cfg);
    cap = this.stamina.fadeCap(state.stamina, cap);
    const turn = this.turning.evaluate(state.speed, curvature, balMul, this.terrain.grip);
    cap = Math.min(cap, turn.speedCap);
    return { cap, turnLoad: turn.load, drift: turn.drift };
  }

  step(state: HorseRaceState, cmd: HorseMotorCommand, dt: number): PhysicsDiagnostics {
    if (!(dt > 0)) throw new Error(`HorsePhysics.step: dt must be > 0 (got ${dt})`);
    const cfg = this.cfg;
    const p = this.profile;
    const effort = clamp(Number.isFinite(cmd.effort) ? cmd.effort : 0, 0, 1);
    const steer = clamp(Number.isFinite(cmd.steer) ? cmd.steer : 0, -1, 1);
    const metabolic = Math.max(0.5, cmd.metabolicMultiplier ?? 1);
    const boost = Math.max(0, cmd.accelerationBoost ?? 0);
    const sample = this.course.sample(state.courseProgress, state.lane);
    // 手前: the horse's own, a little grip lost on the wrong leg in a bend or while changing
    const leadGrip = this.leadLeg.update(dt, sample.curvature, state.speed);
    state.lead = this.leadLeg.lead;
    state.leadChanging = this.leadLeg.changing;
    const grip = clamp((cmd.gripMultiplier ?? 1) * leadGrip, 0.8, 1.2);
    const capped = this.speedCap(state, sample.curvature, sample.grade, grip);
    const { turnLoad, drift } = capped;
    const drive = clamp(Number.isFinite(cmd.drive) ? (cmd.drive as number) : 0, 0, 1);
    const cap = drive > 0 ? Math.min(Math.max(capped.cap, p.vMax), capped.cap * (1 + cfg.driveCapLift * drive)) : capped.cap;

    // --- longitudinal ---
    const v = state.speed;
    const limit = cmd.speedLimit !== undefined && Number.isFinite(cmd.speedLimit) ? Math.max(0, cmd.speedLimit) : Infinity;
    const checked = limit < effort * cap;
    const target = checked ? limit : effort * cap;
    const highSpeed = Math.min(1, v / p.vMax);
    const falloff = cfg.accelHighSpeedFalloff * (1 - cfg.burstFalloffRelief * p.burstN);
    const availableAccel =
      p.accelMax *
        this.fatigue.accelMultiplier(state.fatigue) *
        this.terrain.accel *
        (1 - falloff * highSpeed * highSpeed) *
        (1 + boost) -
      slopeAccelPenalty(sample.grade, p, cfg);
    const desired = (target - v) / cfg.speedResponseTau;
    const maxDecel = checked ? cfg.maxCheckDeceleration : cfg.maxDeceleration;
    let accel: number;
    if (desired >= 0) accel = Math.min(desired, availableAccel);
    else accel = Math.max(desired, -maxDecel);
    const newSpeed = Math.max(0, v + accel * dt);
    const realAccel = (newSpeed - v) / dt;

    // --- lateral ---
    const latMax = Math.min(cfg.lateralSpeedBase + cfg.lateralSpeedRange * p.handlingN, cfg.lateralSpeedRatioCap * newSpeed);
    const desiredLat = steer * latMax + drift;
    const dLat = desiredLat - state.lateralVelocity;
    const maxDLat = cfg.lateralAccel * dt;
    let latV = state.lateralVelocity + clamp(dLat, -maxDLat, maxDLat);
    // Lateral speed can never exceed forward capability.
    latV = clamp(latV, -newSpeed * 0.5, newSpeed * 0.5);
    let lane = state.lane + latV * dt;
    const clamped = this.clampLane(lane);
    if (clamped !== lane) {
      lane = clamped;
      latV = 0;
    }

    // --- progress along the rail reference line ---
    const vMid = (v + newSpeed) / 2;
    const vFwd = Math.sqrt(Math.max(0, vMid * vMid - latV * latV));
    const laneMid = (state.lane + lane) / 2;
    const railR = sample.railRadius;
    const progressRate = railR === null ? vFwd : (vFwd * railR) / (railR + laneMid);
    const newProgress = state.courseProgress + progressRate * dt;

    // --- metabolic ---
    const costFactor = this.terrain.cost * slopeCostFactor(sample.grade, p, cfg);
    const met = {
      speed: vMid,
      acceleration: realAccel,
      costFactor,
      corneringLoad: turnLoad,
      metabolicMultiplier: metabolic,
    };
    const vEq = this.stamina.equivalentSpeed(met);
    const drainRate = this.stamina.drainRate(met);
    const newStamina = this.stamina.step(state.stamina, met, dt);
    const newFatigue = this.fatigue.step(state.fatigue, vEq / p.criticalSpeed, newStamina, dt);

    // --- gait ---
    const stride = this.gait.strideFor(newSpeed, newFatigue);

    // --- world pose (derived, never authoritative) ---
    const pose = this.course.worldPose(newProgress, lane);
    const prevVel = state.velocity;
    const vel = {
      x: (pose.position.x - state.position.x) / dt,
      y: (pose.position.y - state.position.y) / dt,
      z: (pose.position.z - state.position.z) / dt,
    };

    // --- balance (smoothed): degrades with cornering overload and fatigue ---
    const balanceTarget = clamp(1 - Math.max(0, turnLoad - 0.6) / 0.8, 0, 1) * this.fatigue.balanceMultiplier(newFatigue);
    const balance = state.balance + (balanceTarget - state.balance) * Math.min(1, dt / 0.5);

    state.speed = newSpeed;
    state.strideLength = stride.strideLength;
    state.strideFrequency = stride.strideFrequency;
    state.gait = stride.gait;
    state.targetSpeed = target;
    state.currentEffort = effort;
    state.lane = lane;
    state.lateralVelocity = latV;
    state.courseProgress = newProgress;
    state.distanceTravelled += vMid * dt;
    state.stamina = newStamina;
    state.fatigue = newFatigue;
    state.balance = balance;
    state.corneringLoad = turnLoad;
    state.acceleration = {
      x: (vel.x - prevVel.x) / dt,
      y: (vel.y - prevVel.y) / dt,
      z: (vel.z - prevVel.z) / dt,
    };
    state.velocity = vel;
    state.position = pose.position;
    state.heading = pose.heading;

    assertFiniteState(state);
    return { speedCap: cap, availableAccel, drainRate, equivalentSpeed: vEq, corneringLoad: turnLoad, grade: sample.grade };
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Fail loudly on numerical blow-up instead of propagating NaN (spec §18-11). */
export function assertFiniteState(s: HorseRaceState): void {
  const nums: [string, number][] = [
    ['speed', s.speed],
    ['strideLength', s.strideLength],
    ['strideFrequency', s.strideFrequency],
    ['stamina', s.stamina],
    ['fatigue', s.fatigue],
    ['lane', s.lane],
    ['courseProgress', s.courseProgress],
    ['position.x', s.position.x],
    ['position.y', s.position.y],
    ['position.z', s.position.z],
  ];
  for (const [k, v] of nums) {
    if (!Number.isFinite(v)) throw new Error(`HorsePhysics: non-finite ${k} (${v}) for horse ${s.id}`);
  }
}
