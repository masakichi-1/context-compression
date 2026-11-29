import { DEFAULT_RIDING_CONFIG, type RidingConfig } from '../config/RidingConfig';
import type { RandomGenerator } from '../core/RandomGenerator';
import type { HorseMotorCommand, HorseRaceState, RaceContext, RiderInput } from '../core/Types';
import { normalizeAbility } from '../horse/HorseAttributes';
import type { HorseData } from '../horse/HorseEntity';
import { HandFeelSensor, handFeelLabel, type HandFeelLabel } from '../horse/HandFeel';
import { HorseMind, composureLabel, type ComposureLabel } from '../horse/HorseTemperament';
import type { JockeyData } from '../jockey/JockeyEntity';
import { skillN } from '../jockey/JockeySkills';
import type { HorsePhysics, PhysicsDiagnostics } from '../physics/HorsePhysics';
import { BalanceController } from './BalanceController';
import { ReinsController, clamp01 } from './ReinsController';
import { RhythmController } from './RhythmController';
import { WhipController } from './WhipController';

/** What the rider can sense — feeds the HUD and AI jockeys. */
export interface RiderFeedback {
  /** Stride phase 0..1; 0 is the moment a push stroke should land. */
  stridePhase: number;
  strideFrequency: number;
  rhythmSync: number;
  composure: number;
  composureLabel: ComposureLabel;
  /** 手応え as perceived (noisy). */
  handFeel: number;
  handFeelLabel: HandFeelLabel;
  focus: number;
  whipHabituation: number;
  whipBoost: number;
  /** Lateral pull the horse is applying (モタれ), steer units. */
  hang: number;
}

/**
 * Turns RiderInput into a HorseMotorCommand through the horse's mind
 * (spec §5, §6). Used for the player AND (from Phase 3) AI jockeys.
 * It never writes physics state; `observe` only publishes the rider-layer
 * fields (composure, handFeel, focus) into HorseRaceState after a step.
 */
export class PlayerController {
  readonly mind: HorseMind;
  readonly reins: ReinsController;
  readonly rhythm: RhythmController;
  readonly whip: WhipController;
  readonly balance: BalanceController;
  readonly feel: HandFeelSensor;
  private readonly s: Record<keyof JockeyData['skills'], number>;
  private readonly bias: number;
  private readonly whipResponseN: number;
  private readonly compatibility: number;
  private readonly gutsN: number;
  /** 気力 0..1 last tick: share of the requested effort the horse is willing to give. */
  willingness = 1;
  private jink = 0;
  private lastHang = 0;
  private lastPush = 0;
  private lastPosture = 0;
  private lastRestrain = 0;

  constructor(
    readonly horse: HorseData,
    readonly jockey: JockeyData,
    readonly physics: HorsePhysics,
    private readonly rng: RandomGenerator,
    readonly cfg: RidingConfig = DEFAULT_RIDING_CONFIG,
  ) {
    const sk = jockey.skills;
    this.s = {
      restraint: skillN(sk.restraint),
      pushing: skillN(sk.pushing),
      whip: skillN(sk.whip),
      balance: skillN(sk.balance),
      rhythm: skillN(sk.rhythm),
      perception: skillN(sk.perception),
    };
    this.mind = new HorseMind(horse, cfg);
    this.reins = new ReinsController(cfg);
    this.rhythm = new RhythmController(cfg, this.s.rhythm);
    this.whip = new WhipController(cfg, physics.course.data.direction);
    this.balance = new BalanceController(cfg, this.s.balance);
    this.feel = new HandFeelSensor(cfg, this.s.perception, rng.fork('handFeel'));
    this.bias = horse.lateralBias;
    this.whipResponseN = normalizeAbility(horse.quirks.whipResponse);
    this.compatibility = 1 - 0.5 * this.mind.temperamentN * (1 - this.s.restraint);
    this.gutsN = normalizeAbility(horse.abilities.guts);
  }

  command(state: Readonly<HorseRaceState>, raw: RiderInput, ctx: RaceContext, remainingFraction: number, dt: number): HorseMotorCommand {
    const c = this.cfg;
    const input = sanitize(raw);
    const p = this.physics.profile;

    const reins = this.reins.update(input.restrain, dt);
    this.rhythm.update(dt, state.strideFrequency, input.pushStroke && input.push > 0);
    const wev = this.whip.update(dt, input, {
      whipSkillN: this.s.whip,
      responseN: this.whipResponseN,
      temperamentN: this.mind.temperamentN,
      stamina: state.stamina,
    });
    const bal = this.balance.update(input.posture, state.speed / p.vMax);
    this.mind.update(dt, {
      ctx,
      speedOverCS: state.speed / p.criticalSpeed,
      remainingFraction,
      push: input.push,
      gentle: reins.gentle,
      harsh: reins.harsh,
      restraintSkillN: this.s.restraint,
      resent: wev.resent,
      refocus: wev.refocus,
    });
    const K = this.mind.kakari;

    // --- effort: the horse's will vs the rider's request ---
    const own = this.mind.ownEffort();
    const held = Math.max(0, own - input.restrain * c.restrainEffortDrop);
    const pushGain =
      input.push *
      this.rhythm.pushEfficiency *
      bal.pushFactor *
      (0.8 + 0.2 * this.s.pushing) *
      (0.6 + 0.4 * this.mind.focus);
    const request = Math.min(1, held + (1 - held) * pushGain);
    const control =
      request < own
        ? Math.max(0.1, Math.min(1, c.controlBase + c.controlHandling * this.mind.handlingN + c.controlSkill * this.s.restraint - c.controlKakariLoss * K))
        : c.pushControlBase + c.pushControlSkill * this.s.pushing;
    // 気力: a tiring horse starts to ease off; guts resist, the whip restores it briefly.
    const tiredWill = 1 - c.tiredWillLoss * state.fatigue * (1 - c.gutsWillRelief * this.gutsN);
    const sulk = c.whipSulk * Math.max(0, this.whip.habituation - c.whipResentThreshold);
    const duel = ctx.duel ? c.duelGuts * (2 * this.gutsN - 1) : 0;
    this.willingness = Math.max(0.7, Math.min(1, tiredWill + c.whipWill * this.whip.boost + duel) - sulk);
    // やる気: a keen horse on the day gives the full effort, a flat one a little less
    const effort = clamp01((own + (request - own) * control) * this.willingness * (0.94 + 0.12 * state.motivation));

    // --- steering: rein vs モタれ, whip swerve, jinking when out of control ---
    const hang = this.bias * (c.hangBase + c.hangFatigue * state.fatigue + c.hangPush * input.push) * c.hangScale;
    const steerControl = 0.6 + 0.4 * this.mind.handlingN * (1 - 0.5 * K);
    if (K > 0.8) {
      this.jink += (-this.jink / 0.5) * dt + Math.sqrt(dt) * this.rng.gaussian() * (K - 0.8) * 2;
    } else {
      this.jink *= Math.exp(-dt / 0.5);
    }
    const steer = input.rein * steerControl + hang + this.whip.swerve + this.jink;
    this.lastHang = hang;
    this.lastPush = input.push;
    this.lastPosture = input.posture;
    this.lastRestrain = input.restrain;

    const metabolic =
      1 +
      c.kakariCost * Math.pow(K, c.kakariCostPower) +
      this.rhythm.metabolicDelta(input.push) +
      this.whip.metabolicDelta() +
      bal.metabolicDelta +
      c.hangCost * Math.abs(hang);

    return {
      effort,
      steer,
      metabolicMultiplier: Math.max(0.5, metabolic),
      accelerationBoost: this.whip.boost,
      drive: Math.min(1, this.whip.boost / 0.6),
      gripMultiplier: bal.gripMultiplier,
    };
  }

  /** How much of its full acceleration the horse has available right now, 0..1 (its answer to the rider; for the HUD). */
  get readiness(): number {
    return this.lastReadiness;
  }
  private lastReadiness = 1;

  /** The horse's 気性, 0..1 (for the HUD). */
  get temperament(): number {
    return this.mind.temperamentN;
  }

  /** Call after physics.step: updates 手応え and publishes rider-layer fields. */
  observe(state: HorseRaceState, diag: PhysicsDiagnostics, dt: number): void {
    const readiness = diag.availableAccel / this.physics.profile.accelMax;
    this.lastReadiness = clamp01(readiness);
    this.feel.update(dt, {
      stamina: state.stamina,
      fatigue: state.fatigue,
      kakari: this.mind.kakari,
      readiness,
      condition: state.condition,
      compatibility: this.compatibility,
    });
    state.composure = this.mind.composure;
    state.handFeel = this.feel.perceived;
    state.focus = this.mind.focus;
    state.motivation = clamp01(state.motivation);
  }

  feedback(state: Readonly<HorseRaceState>): RiderFeedback {
    return {
      stridePhase: this.rhythm.phase,
      strideFrequency: state.strideFrequency,
      rhythmSync: this.rhythm.sync,
      composure: this.mind.composure,
      composureLabel: composureLabel(this.mind.kakari),
      handFeel: this.feel.perceived,
      handFeelLabel: handFeelLabel(this.feel.perceived),
      focus: this.mind.focus,
      whipHabituation: this.whip.habituation,
      whipBoost: this.whip.boost,
      hang: this.lastHang,
    };
  }

  get pushing(): number {
    return this.lastPush;
  }

  /** Rein tension (抑え 0..1) applied last tick, for animation. */
  get restraining(): number {
    return this.lastRestrain;
  }

  /** Posture applied last tick (−1 upright .. 1 crouch), for animation. */
  get posture(): number {
    return this.lastPosture;
  }
}

function sanitize(i: RiderInput): RiderInput {
  const n = (v: number, lo: number, hi: number) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : 0);
  return {
    restrain: n(i.restrain, 0, 1),
    push: n(i.push, 0, 1),
    pushStroke: !!i.pushStroke,
    whip: i.whip === 'left' || i.whip === 'right' ? i.whip : null,
    showWhip: !!i.showWhip,
    rein: n(i.rein, -1, 1),
    posture: n(i.posture, -1, 1),
  };
}
