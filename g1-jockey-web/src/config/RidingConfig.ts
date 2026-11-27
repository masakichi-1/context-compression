/**
 * Tunable constants of the riding layer (docs/RIDING_SPEC.md).
 * Rates are per second unless stated otherwise.
 */
export interface RidingConfig {
  // --- horse's own will ---
  /** Effort a horse chooses when ridden on a loose rein: base + temperament share. */
  ownEffortBase: number;
  ownEffortTemperament: number;
  /** Extra effort wanted per unit of 掛かり. */
  ownEffortKakari: number;

  // --- rider effort request ---
  /** Effort reduction requested by a full pull. */
  restrainEffortDrop: number;

  // --- control (how far the horse follows the rider) ---
  controlBase: number;
  controlHandling: number;
  controlSkill: number;
  /** Control lost per unit of 掛かり. */
  controlKakariLoss: number;
  pushControlBase: number;
  pushControlSkill: number;

  // --- 掛かり (kakari) dynamics ---
  /** Time constant (s) of the start-of-race excitement. */
  startExcitementTau: number;
  arousalRate: number;
  /** Arousal from running faster than comfortable early on, per unit of (speed/CS − paceComfort). */
  paceArousal: number;
  paceComfort: number;
  /** Arousal from pushing. */
  pushArousal: number;
  settleRate: number;
  /** Restraint above this is a hard pull (fighting the bit). */
  hardPullThreshold: number;
  fightRate: number;
  /** Rein-tension change rate (1/s) treated as fully jerky. */
  jerkScale: number;
  naturalCalming: number;
  /** Arousal multiplier when the horse has cover (a horse directly ahead). */
  coverCalming: number;
  /** Metabolic multiplier added at full 掛かり (applied as k^kakariCostPower). */
  kakariCost: number;
  kakariCostPower: number;

  // --- rhythm ---
  /** Sync moves this fraction towards each stroke's quality. */
  rhythmLearn: number;
  /** Stroke closer than this fraction of a stride period after the previous one counts as rushed. */
  rhythmMinInterval: number;
  autoRhythmBase: number;
  autoRhythmSkill: number;
  /** Seconds without a stroke before sync decays to the auto level. */
  rhythmTimeout: number;
  /** Metabolic multiplier added when pushing fully at sync 0 (subtracted at sync 1, around rhythmNeutral). */
  rhythmCost: number;
  /** Push transmitted at sync 0 (rises linearly to 1 at sync 1). */
  rhythmMinEfficiency: number;
  rhythmNeutral: number;

  // --- willingness (気力) ---
  /** Effort lost at fatigue 1 by a horse with no guts (根性 halves it at most). */
  tiredWillLoss: number;
  gutsWillRelief: number;
  /** Willingness restored per unit of whip boost. */
  whipWill: number;
  /** Willingness lost per unit of whip habituation above whipResentThreshold (horse sulks). */
  whipSulk: number;
  /** Willingness change in a duel: + for a gutsy horse, − for a faint-hearted one (× (2·guts − 1)). */
  duelGuts: number;

  // --- whip ---
  whipBoost: number;
  showWhipBoost: number;
  whipBoostTau: number;
  whipHabituation: number;
  showWhipHabituation: number;
  habituationDecay: number;
  /** Metabolic multiplier added per unit of current boost. */
  whipCost: number;
  /** Habituation above this starts to upset a hot horse. */
  whipResentThreshold: number;
  whipResentKakari: number;
  /** Lateral steer impulse away from the whip side. */
  whipSwerve: number;
  swerveTau: number;

  // --- balance / posture ---
  postureDragSaving: number;
  postureGripEffect: number;
  riderBurden: number;

  // --- モタれ ---
  hangBase: number;
  hangFatigue: number;
  hangPush: number;
  hangScale: number;
  hangCost: number;

  // --- ソラ ---
  idleGapThreshold: number;
  idleRate: number;
  refocusRivalGap: number;
  refocusRate: number;
  showWhipRefocus: number;
  idleEffortLoss: number;

  // --- 手応え perception ---
  perceptionNoise: number;
  perceptionNoiseTau: number;
}

export const DEFAULT_RIDING_CONFIG: RidingConfig = {
  ownEffortBase: 0.9,
  ownEffortTemperament: 0.06,
  ownEffortKakari: 0.1,

  restrainEffortDrop: 0.2,

  controlBase: 0.45,
  controlHandling: 0.3,
  controlSkill: 0.25,
  controlKakariLoss: 0.55,
  pushControlBase: 0.75,
  pushControlSkill: 0.25,

  startExcitementTau: 25,
  arousalRate: 0.25,
  paceArousal: 3,
  paceComfort: 1.12,
  pushArousal: 0.6,
  settleRate: 0.3,
  hardPullThreshold: 0.75,
  fightRate: 0.5,
  jerkScale: 4,
  naturalCalming: 0.04,
  coverCalming: 0.5,
  kakariCost: 0.4,
  kakariCostPower: 1.5,

  rhythmLearn: 0.35,
  rhythmMinInterval: 0.6,
  autoRhythmBase: 0.35,
  autoRhythmSkill: 0.35,
  rhythmTimeout: 1.2,
  rhythmCost: 0.4,
  rhythmNeutral: 0.6,
  rhythmMinEfficiency: 0.35,

  tiredWillLoss: 0.3,
  gutsWillRelief: 0.6,
  whipWill: 0.6,
  whipSulk: 0.25,
  duelGuts: 0.05,

  whipBoost: 0.5,
  showWhipBoost: 0.12,
  whipBoostTau: 1.5,
  whipHabituation: 0.15,
  showWhipHabituation: 0.04,
  habituationDecay: 0.08,
  whipCost: 0.6,
  whipResentThreshold: 0.6,
  whipResentKakari: 0.15,
  whipSwerve: 0.6,
  swerveTau: 0.6,

  postureDragSaving: 0.03,
  postureGripEffect: 0.06,
  riderBurden: 0.06,

  hangBase: 0.25,
  hangFatigue: 0.6,
  hangPush: 0.35,
  hangScale: 0.8,
  hangCost: 0.04,

  idleGapThreshold: 3,
  idleRate: 0.25,
  refocusRivalGap: 2,
  refocusRate: 0.6,
  showWhipRefocus: 0.5,
  idleEffortLoss: 0.1,

  perceptionNoise: 0.15,
  perceptionNoiseTau: 2,
};
