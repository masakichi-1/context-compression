import type { RidingConfig } from '../config/RidingConfig';

export interface BalanceOutput {
  metabolicDelta: number;
  gripMultiplier: number;
  /** Fraction of a push transmitted from this posture. */
  pushFactor: number;
}

/**
 * 姿勢調整 (spec §6-1). A low crouch reduces air resistance at speed and is
 * needed to push effectively; sitting up gives better balance in bends.
 * An unskilled rider is a burden on the horse in either posture.
 */
export class BalanceController {
  constructor(
    private readonly cfg: RidingConfig,
    private readonly balanceSkillN: number,
  ) {}

  update(posture: number, speedRatio: number): BalanceOutput {
    const c = this.cfg;
    const p = Number.isFinite(posture) ? Math.max(-1, Math.min(1, posture)) : 0;
    const s = this.balanceSkillN;
    const drag = -c.postureDragSaving * p * speedRatio * speedRatio;
    const burden = c.riderBurden * (1 - s) * (1 + 0.5 * Math.abs(p) * (1 - s));
    return {
      metabolicDelta: drag + burden,
      gripMultiplier: 1 - c.postureGripEffect * p * (1 - 0.5 * s) + 0.04 * s,
      pushFactor: 0.85 + 0.15 * ((p + 1) / 2),
    };
  }
}
