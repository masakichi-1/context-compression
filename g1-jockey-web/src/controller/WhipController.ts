import type { RidingConfig } from '../config/RidingConfig';
import type { RiderInput } from '../core/Types';
import type { TrackDirection } from '../racing/TrackGeometry';

export interface WhipContext {
  whipSkillN: number;
  /** Horse's whip responsiveness 0..1 */
  responseN: number;
  temperamentN: number;
  stamina: number;
}

export interface WhipEvents {
  /** 掛かり added by resentment this tick. */
  resent: number;
  /** Focus restored this tick (見せムチ). */
  refocus: number;
}

/**
 * ムチ / 見せムチ (spec §6-1, §6-4).
 * Each strike adds a short-lived acceleration boost that decays in ~1 s.
 * Repeated strikes habituate the horse (diminishing returns), cost stamina,
 * make it swerve away from the whip, and upset a hot horse — so spamming the
 * whip is never the best option.
 */
export class WhipController {
  boost = 0;
  habituation = 0;
  /** Lateral steer from swerving away from the whip (-1..1 range units). */
  swerve = 0;
  strikes = 0;
  /** Side of the last strike and number of 見せムチ (visual only). */
  lastSide: 'left' | 'right' = 'right';
  shows = 0;

  constructor(
    private readonly cfg: RidingConfig,
    private readonly direction: TrackDirection,
  ) {}

  update(dt: number, input: Pick<RiderInput, 'whip' | 'showWhip'>, ctx: WhipContext): WhipEvents {
    const c = this.cfg;
    this.boost *= Math.exp(-dt / c.whipBoostTau);
    this.swerve *= Math.exp(-dt / c.swerveTau);
    this.habituation = Math.max(0, this.habituation - c.habituationDecay * dt);
    const ev: WhipEvents = { resent: 0, refocus: 0 };

    if (input.whip) {
      this.strikes++;
      this.lastSide = input.whip;
      const fresh = 1 - Math.min(1, this.habituation);
      const reserve = Math.min(1, ctx.stamina / 0.15); // an empty horse barely responds
      const eff = fresh * (0.5 + 0.5 * ctx.responseN) * (0.7 + 0.3 * ctx.whipSkillN) * (0.3 + 0.7 * reserve);
      this.boost += c.whipBoost * eff;
      if (this.habituation > c.whipResentThreshold) ev.resent = c.whipResentKakari * ctx.temperamentN;
      this.habituation += c.whipHabituation;
      // Horse moves away from the whip. Steer is −1 = towards the rail.
      // On a left-handed course the rail is on the left.
      const awayLeft = input.whip === 'right';
      const leftIsRail = this.direction === 'left';
      const sign = awayLeft === leftIsRail ? -1 : 1;
      this.swerve += sign * c.whipSwerve * (1 - 0.6 * ctx.whipSkillN);
    }
    if (input.showWhip) {
      this.shows++;
      this.boost += c.showWhipBoost * (1 - 0.5 * Math.min(1, this.habituation));
      this.habituation += c.showWhipHabituation;
      ev.refocus = c.showWhipRefocus;
    }
    this.boost = Math.min(this.boost, 0.8);
    return ev;
  }

  metabolicDelta(): number {
    return this.cfg.whipCost * this.boost;
  }
}
