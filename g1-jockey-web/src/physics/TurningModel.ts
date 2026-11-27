import type { PhysicsConfig } from '../config/PhysicsConfig';
import type { HorseProfile } from './HorseProfile';

export interface TurningResult {
  /** a_lat / a_lat_max */
  load: number;
  /** Highest speed tolerated in this curve before the horse checks itself (m/s); Infinity on straights. */
  speedCap: number;
  /** Outward drift velocity caused by overload (m/s, >= 0). */
  drift: number;
}

/**
 * Cornering (spec §4-5): a_lat = v² κ, compared against the lateral grip the
 * horse can hold (balance ability × fatigue × surface grip).
 */
export class TurningModel {
  constructor(
    private readonly p: HorseProfile,
    private readonly cfg: PhysicsConfig,
  ) {}

  maxLateralAccel(balanceMultiplier: number, grip: number): number {
    return (this.cfg.lateralGripBase + this.cfg.lateralGripRange * this.p.balanceN) * balanceMultiplier * grip;
  }

  evaluate(speed: number, curvature: number, balanceMultiplier: number, grip: number): TurningResult {
    if (curvature <= 0) return { load: 0, speedCap: Infinity, drift: 0 };
    const aMax = this.maxLateralAccel(balanceMultiplier, grip);
    const load = (speed * speed * curvature) / aMax;
    return {
      load,
      speedCap: Math.sqrt((aMax * this.cfg.corneringOverload) / curvature),
      drift: Math.max(0, load - 1) * this.cfg.corneringDrift,
    };
  }
}
