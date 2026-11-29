import type { GrowthType } from '../career/CareerTypes';
import type { HorseAbilities } from './HorseAttributes';

/** Ages in years: [start of rise, reach peak, end of peak]. Decline afterwards. */
const CURVES: Record<GrowthType, [number, number, number]> = {
  early: [2.0, 3.0, 4.3],
  normal: [2.0, 3.6, 5.0],
  late: [2.3, 4.6, 6.0],
  sustained: [2.0, 3.6, 6.5],
};

/** Abilities that grow and decline with age (temperament, aptitudes etc. do not). */
export const PHYSICAL: (keyof HorseAbilities)[] = ['speed', 'acceleration', 'endurance', 'burst', 'power', 'fatigueResistance'];

/**
 * Fraction of peak ability at a given age (spec §11 成長・衰え):
 * rises from 0.82 to 1.0 between rise and peak, stays at 1.0 to the end of
 * the peak, then declines 4% a year (never below 0.7).
 */
export function growthFactor(type: GrowthType, ageYears: number): number {
  const [rise, peak, end] = CURVES[type];
  if (ageYears <= rise) return 0.82;
  if (ageYears < peak) {
    const t = (ageYears - rise) / (peak - rise);
    return 0.82 + 0.18 * (t * t * (3 - 2 * t));
  }
  if (ageYears <= end) return 1;
  return Math.max(0.7, 1 - 0.04 * (ageYears - end));
}

export function currentAbilities(peak: HorseAbilities, type: GrowthType, ageYears: number): HorseAbilities {
  const f = growthFactor(type, ageYears);
  const out = { ...peak };
  for (const k of PHYSICAL) out[k] = Math.round(peak[k] * f * 10) / 10;
  return out;
}
