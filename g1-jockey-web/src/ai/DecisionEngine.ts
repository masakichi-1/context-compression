import type { TacticalDecision } from './TacticalPlanner';

/** Combined intent an AI jockey executes until its next decision (spec §7-1 行動決定層). */
export interface Decision extends TacticalDecision {
  targetLane: number;
}

export function combineDecision(t: TacticalDecision, targetLane: number): Decision {
  return { ...t, targetLane };
}
