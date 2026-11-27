import type { PhysicsConfig } from '../config/PhysicsConfig';
import type { HorseGait } from '../core/Types';
import type { HorseProfile } from './HorseProfile';

export interface StrideState {
  gait: HorseGait;
  strideLength: number;
  strideFrequency: number;
}

/**
 * Stride/pitch model (spec §4-1): v = L × f.
 *
 * In the gallop, an intensity u ∈ [0,1] maps to L(u) and f(u):
 *   L(u) = L0 + (Ltop - L0)·u^pL,   f(u) = f0 + (ftop - f0)·u^pf
 * A stride-type horse (bias > 0) gains speed mainly through stride early
 * (pL < 1); a pitch-type horse mainly through frequency. Fatigue shortens
 * the top stride and, less, the top frequency, lowering top speed.
 */
export class GaitModel {
  private readonly pL: number;
  private readonly pf: number;
  private readonly L0: number;

  constructor(
    private readonly p: HorseProfile,
    private readonly cfg: PhysicsConfig,
  ) {
    this.pL = 1 - 0.35 * p.strideBias;
    this.pf = 1 + 0.35 * p.strideBias;
    this.L0 = cfg.gallopMinSpeed / cfg.gallopMinFrequency;
  }

  topStride(fatigue: number): number {
    return this.p.topStrideLength * (1 - this.cfg.fatigueStrideLoss * fatigue);
  }

  topFrequency(fatigue: number): number {
    return this.p.topFrequency * (1 - this.cfg.fatigueFrequencyLoss * fatigue);
  }

  /** Highest speed the gait mechanics allow at this fatigue level. */
  topSpeed(fatigue: number): number {
    return this.topStride(fatigue) * this.topFrequency(fatigue);
  }

  private gallopAt(u: number, Ltop: number, ftop: number): { L: number; f: number } {
    const f0 = this.cfg.gallopMinFrequency;
    return {
      L: this.L0 + (Ltop - this.L0) * Math.pow(u, this.pL),
      f: f0 + (ftop - f0) * Math.pow(u, this.pf),
    };
  }

  /** Stride state producing exactly `speed`; L × f === speed (within float precision). */
  strideFor(speed: number, fatigue: number): StrideState {
    const c = this.cfg;
    if (!(speed > 0)) return { gait: 'stand', strideLength: 0, strideFrequency: 0 };
    if (speed < c.gallopMinSpeed) {
      let gait: HorseGait;
      let f: number;
      if (speed < c.trotMinSpeed) {
        gait = 'walk';
        f = lerp(0.8, 1.0, speed / c.trotMinSpeed);
      } else if (speed < c.canterMinSpeed) {
        gait = 'trot';
        f = lerp(1.3, 1.55, (speed - c.trotMinSpeed) / (c.canterMinSpeed - c.trotMinSpeed));
      } else {
        gait = 'canter';
        f = lerp(1.75, c.gallopMinFrequency, (speed - c.canterMinSpeed) / (c.gallopMinSpeed - c.canterMinSpeed));
      }
      return { gait, strideLength: speed / f, strideFrequency: f };
    }
    const Ltop = this.topStride(fatigue);
    const ftop = this.topFrequency(fatigue);
    let lo = 0;
    let hi = 1;
    const top = this.gallopAt(1, Ltop, ftop);
    if (speed >= top.L * top.f) {
      return { gait: 'gallop', strideLength: speed / top.f, strideFrequency: top.f };
    }
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      const g = this.gallopAt(mid, Ltop, ftop);
      if (g.L * g.f < speed) lo = mid;
      else hi = mid;
    }
    const f = this.gallopAt((lo + hi) / 2, Ltop, ftop).f;
    return { gait: 'gallop', strideLength: speed / f, strideFrequency: f };
  }
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * Math.min(1, Math.max(0, t));
}
