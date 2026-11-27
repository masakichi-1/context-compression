import type { PhysicsConfig } from '../config/PhysicsConfig';
import type { HorseProfile } from './HorseProfile';

/**
 * Fatigue (spec §4-4): a separate, slowly accumulating degradation that never
 * recovers within a race. It grows with sustained load above threshold and
 * accelerates sharply once the stamina reserve is low.
 */
export class FatigueModel {
  private readonly resistance: number;

  constructor(
    p: HorseProfile,
    private readonly cfg: PhysicsConfig,
  ) {
    this.resistance = 1 - cfg.fatigueResistanceEffect * p.fatigueResistanceN;
  }

  rate(load: number, stamina: number): number {
    const c = this.cfg;
    const over = Math.max(0, load - c.fatigueLoadThreshold);
    const depletion = Math.pow(1 - Math.min(1, Math.max(0, stamina)), c.fatigueDepletionPower);
    return this.resistance * (c.fatigueLoadRate * over + c.fatigueDepletionRate * depletion);
  }

  step(fatigue: number, load: number, stamina: number, dt: number): number {
    return Math.min(1, fatigue + this.rate(load, stamina) * dt);
  }

  accelMultiplier(fatigue: number): number {
    return 1 - this.cfg.fatigueAccelLoss * fatigue;
  }

  balanceMultiplier(fatigue: number): number {
    return 1 - this.cfg.fatigueBalanceLoss * fatigue;
  }
}
