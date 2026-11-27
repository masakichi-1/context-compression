import type { PhysicsConfig } from '../config/PhysicsConfig';
import type { HorseData, HorseRaceDay } from '../horse/HorseEntity';
import { normalizeAbility } from '../horse/HorseAttributes';

/**
 * Physical quantities derived once per race from horse data + race-day state.
 * All physics models read this instead of raw 0..100 abilities.
 */
export interface HorseProfile {
  vMax: number;
  topStrideLength: number;
  topFrequency: number;
  /** Stride-vs-pitch bias, -1 (pitch type) .. +1 (stride type). */
  strideBias: number;
  accelMax: number;
  criticalSpeed: number;
  /** Reserve size in metre-equivalents above critical speed. */
  reserve: number;
  /** Aerobic base drain coefficient for this horse. */
  baseDrain: number;
  speedN: number;
  burstN: number;
  powerN: number;
  balanceN: number;
  handlingN: number;
  fatigueResistanceN: number;
  turfN: number;
  dirtN: number;
  heavyGoingN: number;
}

export function deriveProfile(horse: HorseData, day: HorseRaceDay, cfg: PhysicsConfig): HorseProfile {
  const a = horse.abilities;
  const n = normalizeAbility;
  const condition = Math.min(1, Math.max(0, day.condition));
  const kg = day.weightDelta ?? 0;
  const vMax = (cfg.topSpeedBase + cfg.topSpeedRange * n(a.speed)) * (1 + cfg.conditionSpeedEffect * (condition - 0.5)) * (1 - cfg.weightSpeedEffect * kg);
  const strideBias = (n(a.strideAptitude) - n(a.pitchAptitude));
  const topStrideLength = cfg.topStrideLength * (1 + cfg.strideAptitudeEffect * strideBias);
  const enduranceN = n(a.endurance);
  return {
    vMax,
    topStrideLength,
    topFrequency: vMax / topStrideLength,
    strideBias,
    accelMax: cfg.accelBase + cfg.accelRange * n(a.acceleration),
    criticalSpeed: Math.min(
      vMax - cfg.criticalSpeedMinMargin,
      cfg.criticalSpeedBase + cfg.criticalSpeedEndurance * enduranceN + cfg.criticalSpeedTopShare * (vMax - cfg.topSpeedBase),
    ),
    reserve:
      (cfg.reserveBase + cfg.reserveEndurance * enduranceN + cfg.reserveBurst * n(a.burst) + cfg.reserveSpeed * n(a.speed)) *
      (1 + cfg.conditionReserveEffect * (condition - 0.5)) *
      (1 - cfg.weightReserveEffect * kg),
    baseDrain: cfg.baseDrain * (1.25 - cfg.baseDrainEnduranceRelief * enduranceN),
    speedN: n(a.speed),
    burstN: n(a.burst),
    powerN: n(a.power),
    balanceN: n(a.balance),
    handlingN: n(a.handling),
    fatigueResistanceN: n(a.fatigueResistance),
    turfN: n(horse.aptitudes.surface.turf),
    dirtN: n(horse.aptitudes.surface.dirt),
    heavyGoingN: n(horse.aptitudes.heavyGoing),
  };
}
