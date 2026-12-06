import type { PhysicsConfig } from '../config/PhysicsConfig';
import type { Going, Grass, Surface } from '../core/Types';
import type { HorseProfile } from './HorseProfile';

export interface TerrainFactors {
  /** Multiplier on attainable top speed. */
  speed: number;
  /** Multiplier on metabolic cost of running. */
  cost: number;
  /** Multiplier on available acceleration. */
  accel: number;
  /** Multiplier on lateral grip. */
  grip: number;
}

/**
 * Base surface/going table. Dirt is slower than turf, but (as on real
 * sand-based dirt tracks) does not get slower when wet; turf gets heavier.
 */
const GOING_TABLE: Record<Surface, Record<Going, TerrainFactors>> = {
  turf: {
    firm: { speed: 1.0, cost: 1.0, accel: 1.0, grip: 1.0 },
    good: { speed: 0.99, cost: 1.03, accel: 0.97, grip: 0.97 },
    yielding: { speed: 0.975, cost: 1.07, accel: 0.93, grip: 0.93 },
    soft: { speed: 0.96, cost: 1.11, accel: 0.88, grip: 0.88 },
  },
  // JRA dirt is sand: water binds it and it gets a little faster (and less tiring) as it gets
  // wetter, unlike turf (Phase 9-6)
  dirt: {
    firm: { speed: 0.962, cost: 1.05, accel: 0.95, grip: 0.95 },
    good: { speed: 0.964, cost: 1.045, accel: 0.955, grip: 0.95 },
    yielding: { speed: 0.967, cost: 1.04, accel: 0.96, grip: 0.94 },
    soft: { speed: 0.969, cost: 1.04, accel: 0.955, grip: 0.92 },
  },
};

/**
 * Turf calibration against the JRA's official record times (レコードタイム表): the best horses in the best conditions
 * come to about the course record, not 2–3% inside it. (Dirt already agrees with the records.)
 */
export const TURF_CALIBRATION = 1;
export const TURF_COST_CALIBRATION = 1.01;

export function baseTerrain(surface: Surface, going: Going): TerrainFactors {
  return { ...GOING_TABLE[surface][going] };
}

/**
 * 洋芝 (札幌・函館): denser, deeper cool-season grass than 野芝: a little slower and more tiring,
 * so power and stamina count for more. Estimated factors, set (Phase 9-7) so that a 1200 m at
 * 函館 runs about 0.5–1 s slower than at 福島・小倉, as typical JRA times do.
 */
export const YOSHIBA = { speed: 0.995, cost: 1.008, accel: 0.985 };

/** Terrain factors adjusted for this horse's surface / heavy-going aptitude and power. */
export function terrainFor(surface: Surface, going: Going, p: HorseProfile, grass: Grass = 'noshiba'): TerrainFactors {
  const t = terrainForGrass(surface, going, p);
  if (surface !== 'turf' || grass !== 'yoshiba') return t;
  // a powerful horse loses less of its speed in the deeper grass
  const powerScale = 1.3 - 0.6 * p.powerN;
  return {
    speed: t.speed * (1 - (1 - YOSHIBA.speed) * powerScale),
    cost: t.cost * YOSHIBA.cost,
    accel: t.accel * (1 - (1 - YOSHIBA.accel) * powerScale),
    grip: t.grip,
  };
}

function terrainForGrass(surface: Surface, going: Going, p: HorseProfile): TerrainFactors {
  const base = baseTerrain(surface, going);
  const surfaceN = surface === 'turf' ? p.turfN : p.dirtN;
  // Surface aptitude: up to -3% top speed and +6% cost for a horse with no aptitude.
  const surfSpeed = 0.97 + 0.03 * surfaceN;
  const surfCost = 1 + 0.06 * (1 - surfaceN);
  // Heavy-going aptitude and power scale the going penalty relative to firm.
  const firm = GOING_TABLE[surface].firm;
  const heavyScale = 1.4 - 0.8 * p.heavyGoingN; // 0.6 .. 1.4
  const powerScale = 1.3 - 0.6 * p.powerN; // 0.7 .. 1.3
  const speedPenalty = (firm.speed - base.speed) * heavyScale;
  // A good mudder is also more *efficient* on soft ground, not just faster.
  const costPenalty = (base.cost - firm.cost) * powerScale * heavyScale;
  const accelPenalty = (firm.accel - base.accel) * powerScale;
  return {
    speed: (firm.speed - speedPenalty) * surfSpeed * (surface === 'turf' ? TURF_CALIBRATION : 1),
    cost: (firm.cost + costPenalty) * surfCost * (surface === 'turf' ? TURF_COST_CALIBRATION : 1),
    accel: firm.accel - accelPenalty,
    grip: base.grip,
  };
}

/** Top-speed multiplier on a gradient (uphill only; downhill gives no extra top speed). */
export function slopeSpeedFactor(grade: number, p: HorseProfile, cfg: PhysicsConfig): number {
  if (grade <= 0) return 1;
  return Math.max(0.6, 1 - grade * cfg.slopeSpeedLoss * (1.25 - 0.5 * p.powerN));
}

/** Gravity component reducing (uphill) or adding to (downhill) available acceleration, m/s². */
export function slopeAccelPenalty(grade: number, p: HorseProfile, cfg: PhysicsConfig): number {
  const relief = grade > 0 ? 1 - cfg.powerSlopeRelief * p.powerN : 0.5;
  return cfg.gravity * grade * cfg.slopeAccelFactor * relief;
}

/** Metabolic cost multiplier of a gradient. Never below 0.6. */
export function slopeCostFactor(grade: number, p: HorseProfile, cfg: PhysicsConfig): number {
  if (grade >= 0) return 1 + grade * cfg.slopeUphillCost * (1.2 - cfg.powerSlopeRelief * p.powerN);
  return Math.max(0.6, 1 + grade * cfg.slopeDownhillSaving);
}
