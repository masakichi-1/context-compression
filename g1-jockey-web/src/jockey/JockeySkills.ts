/** Rider technique (0..100). Grows with experience (Phase 6). */
export interface JockeySkills {
  /** 抑え: settling a horse without a fight. */
  restraint: number;
  /** 追い: drive transmitted when pushing. */
  pushing: number;
  /** ムチ: effect per strike, fewer swerves. */
  whip: number;
  /** バランス: burden on the horse, cornering. */
  balance: number;
  /** リズム感: default rhythm when not timing strokes manually. */
  rhythm: number;
  /** 手応え察知: accuracy of the 手応え the rider perceives. */
  perception: number;
}

export function skillN(v: number): number {
  return Math.min(1, Math.max(0, v / 100));
}
