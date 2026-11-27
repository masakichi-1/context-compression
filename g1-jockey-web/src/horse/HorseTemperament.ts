import type { RidingConfig } from '../config/RidingConfig';
import type { RaceContext } from '../core/Types';
import { normalizeAbility } from './HorseAttributes';
import type { HorseData } from './HorseEntity';

export type ComposureLabel = '非常に良好' | '良好' | '普通' | 'やや掛かり気味' | '掛かり' | '制御困難';

/** 折り合い label from 掛かり level (spec §5-1). */
export function composureLabel(kakari: number): ComposureLabel {
  if (kakari < 0.1) return '非常に良好';
  if (kakari < 0.25) return '良好';
  if (kakari < 0.45) return '普通';
  if (kakari < 0.6) return 'やや掛かり気味';
  if (kakari < 0.8) return '掛かり';
  return '制御困難';
}

export interface MindInputs {
  ctx: RaceContext;
  /** Current speed / critical speed. */
  speedOverCS: number;
  /** Fraction of the race distance still to run, 1..0. */
  remainingFraction: number;
  push: number;
  gentle: number;
  harsh: number;
  restraintSkillN: number;
  resent: number;
  refocus: number;
}

/**
 * The horse's mental state (spec §5-2, §6-4):
 *  - kakari (掛かり) 0..1: eagerness to run faster than the rider wants.
 *    Rises with temperament × arousal (start excitement, pace, pushing early,
 *    horses around); falls under gentle restraint (better with a skilled
 *    rider and a tractable horse); a hard or jerky pull makes it worse.
 *  - focus (集中) 0..1: drops when idling in front (ソラを使う).
 */
export class HorseMind {
  kakari: number;
  focus = 1;
  readonly temperamentN: number;
  readonly handlingN: number;
  readonly idlingN: number;

  constructor(
    horse: HorseData,
    private readonly cfg: RidingConfig,
  ) {
    this.temperamentN = normalizeAbility(horse.abilities.temperament);
    this.handlingN = normalizeAbility(horse.abilities.handling);
    this.idlingN = normalizeAbility(horse.quirks.idling);
    this.kakari = 0.1 + 0.2 * this.temperamentN;
  }

  get composure(): number {
    return 1 - this.kakari;
  }

  /** Effort the horse would choose on a loose rein. */
  ownEffort(): number {
    const c = this.cfg;
    const idle = (1 - this.focus) * c.idleEffortLoss;
    return Math.min(1, c.ownEffortBase + c.ownEffortTemperament * this.temperamentN + c.ownEffortKakari * this.kakari - idle);
  }

  update(dt: number, m: MindInputs): void {
    const c = this.cfg;
    const K = this.kakari;
    const early = Math.max(0, Math.min(1, m.remainingFraction));
    // Cover (a horse directly ahead) calms everything except the rider's own pushing.
    const cover = m.ctx.hasCover ? c.coverCalming : 1;
    const arousal =
      cover *
        (Math.exp(-m.ctx.elapsed / c.startExcitementTau) +
          m.ctx.pacePressure +
          c.paceArousal * Math.max(0, m.speedOverCS - c.paceComfort) * early) +
      c.pushArousal * m.push * early;
    const settle = c.settleRate * m.gentle * (0.4 + 0.6 * m.restraintSkillN) * (0.5 + 0.5 * this.handlingN);
    const dK =
      c.arousalRate * this.temperamentN * arousal * (1 - K) -
      settle * K +
      c.fightRate * m.harsh * this.temperamentN * (1 - K) -
      c.naturalCalming * K;
    this.kakari = clamp01(K + dK * dt + m.resent);

    // ソラ: idling in front with nothing close behind.
    let f = this.focus;
    const ctx = m.ctx;
    if (ctx.isLeading && ctx.gapBehind > c.idleGapThreshold) {
      const gapFactor = Math.min(1, (ctx.gapBehind - c.idleGapThreshold) / 5);
      f -= c.idleRate * this.idlingN * gapFactor * dt;
    }
    if (!ctx.isLeading || ctx.gapBehind < c.refocusRivalGap) f += c.refocusRate * dt;
    f += 0.3 * m.push * dt + m.refocus;
    this.focus = clamp01(f);
  }
}

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}
