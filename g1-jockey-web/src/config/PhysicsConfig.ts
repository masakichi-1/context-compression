/**
 * All tunable constants of the locomotion model (docs/PHYSICS_SPEC.md).
 * Abilities are given on a 0..100 scale and normalised to n = value/100 before use.
 * Units: metres, seconds, m/s, m/s².
 */
export interface PhysicsConfig {
  gravity: number;

  // --- top speed & gait ---
  /** vMax = topSpeedBase + topSpeedRange * speedN */
  topSpeedBase: number;
  topSpeedRange: number;
  /** condition (0..1, 0.5 = normal) scales vMax by 1 + conditionSpeedEffect * (condition - 0.5) */
  conditionSpeedEffect: number;
  /** condition scales the reserve by 1 + conditionReserveEffect * (condition - 0.5). */
  conditionReserveEffect: number;
  /** Top speed / reserve change per kg of extra weight carried (fractions). */
  weightSpeedEffect: number;
  weightReserveEffect: number;
  /** Gallop entry speed and stride/frequency there. */
  gallopMinSpeed: number;
  gallopMinFrequency: number;
  /** Top-speed stride length for a neutral horse (m). */
  topStrideLength: number;
  /** ± fraction of topStrideLength shifted by stride-vs-pitch aptitude. */
  strideAptitudeEffect: number;
  canterMinSpeed: number;
  trotMinSpeed: number;
  walkMinSpeed: number;

  // --- acceleration ---
  accelBase: number;
  accelRange: number;
  /** How strongly available acceleration falls as speed nears vMax (reduced by burst). */
  accelHighSpeedFalloff: number;
  burstFalloffRelief: number;
  /** Time constant (s) of chasing the target speed. */
  speedResponseTau: number;
  /** Top-speed lift at drive = 1 (fraction), capped at fresh vMax. */
  driveCapLift: number;
  /** Max natural deceleration (m/s²). */
  maxDeceleration: number;
  /** Max deceleration when checked by a horse ahead (m/s²). */
  maxCheckDeceleration: number;

  // --- stamina (critical-speed model) ---
  /**
   * Critical speed (m/s), set mainly by aerobic capacity (endurance):
   * CS = criticalSpeedBase + criticalSpeedEndurance·enduranceN + criticalSpeedTopShare·(vMax − topSpeedBase),
   * capped at vMax − criticalSpeedMinMargin.
   */
  criticalSpeedBase: number;
  criticalSpeedEndurance: number;
  criticalSpeedTopShare: number;
  criticalSpeedMinMargin: number;
  /** Reserve (metre-equivalents) = reserveBase + reserveEndurance·enduranceN + reserveBurst·burstN + reserveSpeed·speedN. */
  reserveBase: number;
  reserveEndurance: number;
  reserveBurst: number;
  reserveSpeed: number;
  /** Base (aerobic) drain coefficient, multiplied by (vEq/CS)² and by (1.25 − relief·enduranceN). */
  baseDrain: number;
  baseDrainEnduranceRelief: number;
  /**
   * Excess drain on the absolute excess e = max(0, vEq − CS):
   * rate = e + excessDrainSuperlinear · e^excessDrainPower / excessDrainReference^(excessDrainPower−1).
   * Superlinear so that running far above CS is disproportionately expensive.
   */
  excessDrainSuperlinear: number;
  excessDrainPower: number;
  excessDrainReference: number;
  /** Extra metre-equivalent drain per m/s² of positive acceleration. */
  accelDrain: number;
  /** Cornering drain per unit of (load - cornerDrainThreshold)². */
  cornerDrain: number;
  cornerDrainThreshold: number;
  /** Stamina fraction below which the horse starts to fade. */
  fadeThreshold: number;
  /** Speed of an exhausted horse as a fraction of CS. */
  exhaustedSpeedRatio: number;

  // --- fatigue ---
  /** dF/dt per unit of load above fatigueLoadThreshold. */
  fatigueLoadRate: number;
  fatigueLoadThreshold: number;
  /** dF/dt coefficient on (1 - stamina)^fatigueDepletionPower. */
  fatigueDepletionRate: number;
  fatigueDepletionPower: number;
  /** Fatigue resistance scales the fatigue rates by (1 - fatigueResistanceEffect * resistanceN). */
  fatigueResistanceEffect: number;
  fatigueAccelLoss: number;
  fatigueStrideLoss: number;
  fatigueFrequencyLoss: number;
  fatigueBalanceLoss: number;

  // --- slope ---
  slopeSpeedLoss: number;
  slopeAccelFactor: number;
  slopeUphillCost: number;
  slopeDownhillSaving: number;
  powerSlopeRelief: number;

  // --- cornering ---
  lateralGripBase: number;
  lateralGripRange: number;
  /** Speed tolerated above the comfortable cornering speed, as a ratio of grip. */
  corneringOverload: number;
  /** Outward drift (m/s) per unit of lateral overload. */
  corneringDrift: number;

  // --- lateral movement ---
  lateralSpeedBase: number;
  lateralSpeedRange: number;
  lateralAccel: number;
  /** Max lateral speed as a fraction of forward speed. */
  lateralSpeedRatioCap: number;
  /** Minimum distance between horse centre-line and either rail (m). */
  railClearance: number;
}

export const DEFAULT_PHYSICS_CONFIG: PhysicsConfig = {
  gravity: 9.81,

  topSpeedBase: 16.4,
  topSpeedRange: 3.0,
  conditionSpeedEffect: 0.06,
  conditionReserveEffect: 0.1,
  weightSpeedEffect: 0.0012,
  weightReserveEffect: 0.004,
  gallopMinSpeed: 9,
  gallopMinFrequency: 1.95,
  topStrideLength: 7.2,
  strideAptitudeEffect: 0.07,
  canterMinSpeed: 5.5,
  trotMinSpeed: 2.2,
  walkMinSpeed: 0.2,

  accelBase: 2.6,
  accelRange: 1.4,
  accelHighSpeedFalloff: 0.8,
  burstFalloffRelief: 0.45,
  speedResponseTau: 0.8,
  driveCapLift: 0.03,
  maxDeceleration: 1.6,
  maxCheckDeceleration: 3.5,

  criticalSpeedBase: 13.2,
  criticalSpeedEndurance: 1.4,
  criticalSpeedTopShare: 0.3,
  criticalSpeedMinMargin: 0.8,
  reserveBase: 350,
  reserveEndurance: 100,
  reserveBurst: 120,
  reserveSpeed: 250,
  baseDrain: 0.35,
  baseDrainEnduranceRelief: 1.0,
  excessDrainSuperlinear: 1,
  excessDrainPower: 3,
  excessDrainReference: 3,
  accelDrain: 1.0,
  cornerDrain: 2.0,
  cornerDrainThreshold: 0.5,
  fadeThreshold: 0.2,
  exhaustedSpeedRatio: 0.9,

  fatigueLoadRate: 0.008,
  fatigueLoadThreshold: 1.0,
  fatigueDepletionRate: 0.012,
  fatigueDepletionPower: 4,
  fatigueResistanceEffect: 0.5,
  fatigueAccelLoss: 0.5,
  fatigueStrideLoss: 0.12,
  fatigueFrequencyLoss: 0.05,
  fatigueBalanceLoss: 0.3,

  // Phase 9-7: set against the official JRA profiles: 中山's 5.3 m (final hill 2.2 m) costs a
  // 2000 m winner about 2 s and the last 600 m about 1 s, as typical 中山/東京 times differ
  slopeSpeedLoss: 1.6,
  slopeAccelFactor: 0.7,
  slopeUphillCost: 5,
  slopeDownhillSaving: 4,
  powerSlopeRelief: 0.4,

  lateralGripBase: 3.4,
  lateralGripRange: 1.6,
  corneringOverload: 1.15,
  corneringDrift: 4,

  lateralSpeedBase: 1.2,
  lateralSpeedRange: 0.8,
  lateralAccel: 2.0,
  lateralSpeedRatioCap: 0.25,
  railClearance: 0.6,
};
