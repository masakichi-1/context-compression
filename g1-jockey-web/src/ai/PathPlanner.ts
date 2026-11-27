import type { Personality } from './PersonalityModel';
import type { PerceivedHorse } from './PerceptionSystem';

export interface PathInput {
  lane: number;
  speed: number;
  minLane: number;
  maxLane: number;
  /** Curvature (1/m) of the course ~40 m ahead at the rail. */
  curvatureAhead: number;
  wantProgress: boolean;
  others: readonly PerceivedHorse[];
  bodyLength: number;
  bodyWidth: number;
}

export interface LaneScore {
  lane: number;
  score: number;
  clearAhead: number;
  feasible: boolean;
}

const HORIZON = 1.5;

/**
 * Path layer (spec §7-5). Generates candidate lanes and scores each using
 * predicted positions of perceived horses over a short horizon:
 * free running room ahead, sideways distance, risk of cutting across a horse
 * alongside, ground lost by running wide on a bend, and personality.
 */
export function planPath(i: PathInput, p: Personality, current: number | null): { target: number; scores: LaneScore[] } {
  const cands = new Set<number>();
  const step = 1.2;
  for (const d of [0, -step, step, -2 * step, 2 * step]) cands.add(round1(clamp(i.lane + d, i.minLane, i.maxLane)));
  cands.add(round1(i.minLane));
  if (current !== null) cands.add(round1(clamp(current, i.minLane, i.maxLane)));

  const scores: LaneScore[] = [];
  for (const lane of cands) {
    const shift = lane - i.lane;
    // free room ahead in this lane after HORIZON seconds
    let clear = 30;
    let feasible = true;
    for (const o of i.others) {
      const predDs = o.ds + (o.speed - i.speed) * HORIZON;
      const otherLane = o.dd; // relative to me
      if (Math.abs(otherLane - shift) < i.bodyWidth + 0.15 && predDs > -i.bodyLength * 0.5) {
        clear = Math.min(clear, predDs - i.bodyLength);
      }
      // Cutting across: a horse alongside sits between me and the target lane.
      if (Math.abs(o.ds) < i.bodyLength + 0.5) {
        const between = shift > 0 ? otherLane > 0.2 && otherLane < shift + i.bodyWidth : otherLane < -0.2 && otherLane > shift - i.bodyWidth;
        if (between && Math.abs(shift) > 0.3) feasible = false;
      }
    }
    clear = Math.max(-2, clear);
    const progressWeight = i.wantProgress ? 1 : 0.1;
    const offRail = lane - i.minLane;
    // Ground lost by running wide: always a little (next bend), much more on a bend.
    const ground = offRail * (0.035 + i.curvatureAhead * 40 * 0.35) * (0.6 + 0.8 * p.railPreference);
    let score = progressWeight * Math.min(clear, 15) / 15 - 0.03 * Math.abs(shift) / step - ground;
    // Not trying to make ground: sitting in behind a horse (slipstream, cover) is good.
    if (!i.wantProgress && clear > 0.3 && clear < 6) score += 0.2;
    if (current !== null && Math.abs(lane - current) < 0.3) score += 0.02; // hysteresis
    if (!feasible) score -= 1.5 * (1 - 0.6 * p.riskTolerance);
    scores.push({ lane, score, clearAhead: clear, feasible });
  }
  // Patient riders stay put unless a lane is clearly better.
  scores.sort((a, b) => b.score - a.score);
  const best = scores[0]!;
  const stay = scores.find((s) => Math.abs(s.lane - (current ?? i.lane)) < 0.3);
  const margin = 0.01 + 0.04 * p.patience;
  const target = stay && best.score - stay.score < margin ? stay.lane : best.lane;
  return { target, scores };
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
function round1(v: number): number {
  return Math.round(v * 10) / 10;
}
