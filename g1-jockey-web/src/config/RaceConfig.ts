/** Constants for multi-horse interaction (docs/AI_SPEC.md, docs/PHYSICS_SPEC.md §9). */
export interface RaceConfig {
  /** Horse body length along the course (m). Centre-to-centre spacing nose-to-tail. */
  bodyLength: number;
  /** Horse body width (m). Centre-to-centre lateral spacing side by side. */
  bodyWidth: number;
  /** Lateral offset below which a horse ahead is "in the way" (m). */
  laneOverlap: number;
  /** Clear gap (m) kept behind a horse ahead. */
  followGap: number;
  /** Clear gap (m) within which the follower's speed is limited. */
  blockLookahead: number;
  /** Speed allowed above the leader's per metre of extra clear gap (1/s). */
  approachGain: number;
  /** Max metabolic saving behind a horse (fraction). */
  draftMax: number;
  /** Clear gap (m) up to which drafting works. */
  draftRange: number;
  /** pacePressure per horse alongside. */
  alongsidePressure: number;
  boxedPressure: number;
  /** Clear gap (m) within which a horse ahead counts as cover (壁). */
  coverRange: number;
  /** Lateral spacing of starting gates (m) and lane of gate 1. */
  gateSpacing: number;
  firstGateLane: number;
  /** Balance lost per contact. */
  contactBalanceLoss: number;
  /** Speed lost per contact (fraction). */
  contactSpeedLoss: number;
}

export const DEFAULT_RACE_CONFIG: RaceConfig = {
  bodyLength: 2.5,
  bodyWidth: 0.9,
  laneOverlap: 1.0,
  followGap: 0.6,
  blockLookahead: 4,
  approachGain: 1.5,
  draftMax: 0.12,
  draftRange: 6,
  alongsidePressure: 0.12,
  boxedPressure: 0.25,
  coverRange: 8,
  gateSpacing: 1.15,
  firstGateLane: 1.2,
  contactBalanceLoss: 0.03,
  contactSpeedLoss: 0.003,
};
