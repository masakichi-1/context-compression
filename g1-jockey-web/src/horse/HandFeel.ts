import type { RidingConfig } from '../config/RidingConfig';
import type { RandomGenerator } from '../core/RandomGenerator';

export type HandFeelLabel = '抜群' | '十分' | '普通' | 'やや苦しい' | '苦しい' | '一杯';

export function handFeelLabel(v: number): HandFeelLabel {
  if (v > 0.8) return '抜群';
  if (v > 0.65) return '十分';
  if (v > 0.5) return '普通';
  if (v > 0.35) return 'やや苦しい';
  if (v > 0.2) return '苦しい';
  return '一杯';
}

export interface HandFeelInputs {
  stamina: number;
  fatigue: number;
  kakari: number;
  /** Available acceleration / horse's maximum (0..1): how the horse answers. */
  readiness: number;
  condition: number;
  /** Rider–horse fit 0..1. */
  compatibility: number;
}

/**
 * 手応え (spec §5-3): the rider's sense of what is left. Built from reserve,
 * freshness, composure, responsiveness, condition and rider fit — NOT a copy of
 * stamina. What the rider perceives is blurred by slowly varying noise whose
 * size shrinks with the rider's perception skill.
 */
export class HandFeelSensor {
  private noise = 0;
  trueValue = 1;
  perceived = 1;

  constructor(
    private readonly cfg: RidingConfig,
    private readonly perceptionN: number,
    private readonly rng: RandomGenerator,
  ) {}

  static evaluate(i: HandFeelInputs): number {
    const v =
      0.5 * Math.pow(Math.max(0, i.stamina), 0.8) +
      0.15 * (1 - i.fatigue) +
      0.15 * (1 - i.kakari) +
      0.1 * Math.max(0, Math.min(1, i.readiness)) +
      0.1 * i.condition;
    return Math.max(0, Math.min(1, v * (0.9 + 0.1 * i.compatibility)));
  }

  update(dt: number, inputs: HandFeelInputs): number {
    this.trueValue = HandFeelSensor.evaluate(inputs);
    // Ornstein–Uhlenbeck noise, unit stationary sd.
    const tau = this.cfg.perceptionNoiseTau;
    this.noise += (-this.noise / tau) * dt + Math.sqrt((2 * dt) / tau) * this.rng.gaussian();
    const sd = this.cfg.perceptionNoise * (1 - this.perceptionN);
    this.perceived = Math.max(0, Math.min(1, this.trueValue + sd * this.noise));
    return this.perceived;
  }
}
