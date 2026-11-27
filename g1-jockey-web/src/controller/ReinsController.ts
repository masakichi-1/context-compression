import type { RidingConfig } from '../config/RidingConfig';

export interface ReinsOutput {
  /** Restraint that settles the horse (smooth, not a hard pull). 0..1 */
  gentle: number;
  /** How rough the contact is (hard pull and/or jerky hands). 0..1 */
  harsh: number;
}

/**
 * 抑え (spec §5-1, §6-1). Smooth, moderate tension settles the horse; a hard
 * pull or jerky hands make it fight. Jerkiness = smoothed rate of change of
 * rein tension.
 */
export class ReinsController {
  private prev: number | null = null;
  private jerk = 0;

  constructor(private readonly cfg: RidingConfig) {}

  update(restrain: number, dt: number): ReinsOutput {
    const r = clamp01(restrain);
    const rate = this.prev === null ? 0 : Math.abs(r - this.prev) / dt;
    this.prev = r;
    this.jerk += (rate - this.jerk) * Math.min(1, dt / 0.4);
    const c = this.cfg;
    const hardPull = Math.max(0, (r - c.hardPullThreshold) / (1 - c.hardPullThreshold));
    const harsh = clamp01(hardPull + this.jerk / c.jerkScale);
    const gentle = Math.min(r, c.hardPullThreshold) * (1 - harsh);
    return { gentle, harsh };
  }

  get jerkiness(): number {
    return this.jerk;
  }
}

export function clamp01(v: number): number {
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
}
