import type { PhysicsConfig } from '../config/PhysicsConfig';
import type { HorseProfile } from './HorseProfile';

export interface MetabolicInput {
  speed: number;
  /** Forward acceleration this step (m/s²). */
  acceleration: number;
  /** Combined terrain × slope cost multiplier. */
  costFactor: number;
  /** Lateral load ratio (a_lat / a_lat_max). */
  corneringLoad: number;
  /** Rider/temperament multiplier (掛かり etc.), >= 0.5. */
  metabolicMultiplier: number;
}

/**
 * Critical-speed stamina model (spec §4-3).
 * The horse has a reserve (metre-equivalents). Running at an "equivalent
 * speed" vEq above critical speed CS drains a superlinear function of the
 * excess (see PhysicsConfig.excessDrainSuperlinear); below CS only a small
 * aerobic base drain remains. There is no regeneration term:
 * stamina can never increase during a race.
 */
export class StaminaModel {
  constructor(
    private readonly p: HorseProfile,
    private readonly cfg: PhysicsConfig,
  ) {}

  equivalentSpeed(m: MetabolicInput): number {
    const c = this.cfg;
    const corner = Math.max(0, m.corneringLoad - c.cornerDrainThreshold);
    return (
      m.speed * m.costFactor + c.accelDrain * Math.max(0, m.acceleration) + c.cornerDrain * corner * corner
    );
  }

  /** Drain in metre-equivalents per second (always >= 0). */
  drainRate(m: MetabolicInput): number {
    const vEq = this.equivalentSpeed(m);
    const cs = this.p.criticalSpeed;
    const mult = Math.max(0.5, m.metabolicMultiplier);
    const ratio = vEq / cs;
    const c = this.cfg;
    const e = Math.max(0, vEq - cs);
    const excess = e + (c.excessDrainSuperlinear * Math.pow(e, c.excessDrainPower)) / Math.pow(c.excessDrainReference, c.excessDrainPower - 1);
    return mult * (excess + this.p.baseDrain * ratio * ratio);
  }

  /** New stamina fraction after dt. Monotonically non-increasing, clamped at 0. */
  step(stamina: number, m: MetabolicInput, dt: number): number {
    const next = stamina - (this.drainRate(m) * dt) / this.p.reserve;
    return next < 0 ? 0 : Math.min(stamina, next);
  }

  /**
   * Speed cap imposed by depletion: above fadeThreshold no effect; below it the
   * cap blends smoothly down to exhaustedSpeedRatio × CS at zero stamina.
   */
  fadeCap(stamina: number, uncapped: number): number {
    const c = this.cfg;
    if (stamina >= c.fadeThreshold) return uncapped;
    const exhausted = this.p.criticalSpeed * c.exhaustedSpeedRatio;
    if (uncapped <= exhausted) return uncapped;
    const t = Math.max(0, stamina / c.fadeThreshold);
    const smooth = t * t * (3 - 2 * t);
    return exhausted + (uncapped - exhausted) * smooth;
  }
}
