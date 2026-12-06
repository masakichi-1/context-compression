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
  /** Metres left to run and the race distance: the riders play for the best result, which changes with how much is left. */
  remaining?: number;
  /** 千直 (a straight course): the field heads for the outer rail. 0 = no pull, 1 = the usual pull. */
  outerBias?: number;
  /** Just out of the gate: a rider moves across only into a lane with a couple of lengths clear in front (斜行). */
  early?: boolean;
}

export interface LaneScore {
  lane: number;
  score: number;
  clearAhead: number;
  feasible: boolean;
}

const HORIZON = 1.5;
/** How much the ground lost by running wide counts against a lane (distance loss 距離ロス: the riders weigh it more than before). */
export const GROUND_COST = 1.3;
/** The pull toward the outer rail of a straight course, as score for the whole width of the track. */
export const OUTER_PULL = 1.8;
/** 馬群: the pull of a neighbour beside the lane (a field runs two and three wide, not in a file). */
export const COHESION = 0.25;
/** Metres from the line at which a rider who wants to make ground starts to look for the open lane. */
export const FINAL_STRETCH = 450;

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
  if ((i.outerBias ?? 0) > 0) cands.add(round1(i.maxLane));
  if (current !== null) cands.add(round1(clamp(current, i.minLane, i.maxLane)));

  const scores: LaneScore[] = [];
  for (const lane of cands) {
    const shift = lane - i.lane;
    // free room ahead in this lane after HORIZON seconds
    let clear = 30;
    let feasible = true;
    // how many horses alongside the move would cross behind: each is a place given away (and a check)
    let crossed = 0;
    for (const o of i.others) {
      const predDs = o.ds + (o.speed - i.speed) * HORIZON;
      const otherLane = o.dd; // relative to me
      if (Math.abs(otherLane - shift) < i.bodyWidth + 0.15 && predDs > -i.bodyLength * 0.5) {
        clear = Math.min(clear, predDs - i.bodyLength);
      }
      // Cutting across: a horse alongside sits between me and the target lane.
      if (Math.abs(o.ds) < i.bodyLength + 0.5) {
        const between = shift > 0 ? otherLane > 0.2 && otherLane < shift + i.bodyWidth : otherLane < -0.2 && otherLane > shift - i.bodyWidth;
        if (between && Math.abs(shift) > 0.3) {
          feasible = false;
          crossed++;
        }
      }
    }
    clear = Math.max(-2, clear);
    // 最善の結果を求める: in the closing stretch a rider who wants to make ground goes where the room is, however wide,
    // and the ground lost no longer counts for much (there is no bend left to lose it on); earlier the line is kept
    const finalDrive = i.remaining !== undefined && i.remaining < FINAL_STRETCH && i.wantProgress ? 1 : 0;
    const progressWeight = i.wantProgress ? 1 + 0.9 * finalDrive : 0.1;
    const offRail = lane - i.minLane;
    // Ground lost by running wide: always a little (next bend), much more on a bend.
    // (a straight course has no bend to lose ground on)
    const ground = (i.outerBias ?? 0) > 0 ? 0 : GROUND_COST * (1 - 0.8 * finalDrive) * offRail * (0.12 + i.curvatureAhead * 40 * 0.35) * (0.6 + 0.8 * p.railPreference);
    // 千直: no bend, and the ground at the outer rail is the better: the field gathers along it, so the pull cancels the cost of the width
    const width = Math.max(1, i.maxLane - i.minLane);
    // the pull grows toward the outer rail but stays modest, and a horse is drawn to its neighbours (the field packs side by side)
    const outer = (i.outerBias ?? 0) * OUTER_PULL * ((lane - i.minLane) / width);
    let cohesion = 0;
    {
      const near = i.others.filter((o) => Math.abs(o.ds) < i.bodyLength * ((i.outerBias ?? 0) > 0 ? 6 : 1.5));
      if (near.length > 0) {
        // the room beside the lane: a lane with a horse (or two) next to it is held, an empty one is not
        const beside = near.filter((o) => Math.abs(o.dd - shift) > i.bodyWidth * 0.8 && Math.abs(o.dd - shift) < i.bodyWidth * 2.6).length;
        cohesion = Math.min(2, beside) * ((i.outerBias ?? 0) > 0 ? 0.3 : COHESION);
      }
    }
    let score = progressWeight * Math.min(clear, 15) / 15 - 0.03 * Math.abs(shift) / step - ground + outer + cohesion;
    // Not trying to make ground: sitting in behind a horse (slipstream, cover) is good.
    if (!i.wantProgress && clear > 0.3 && clear < 6) score += 0.2;
    if (current !== null && Math.abs(lane - current) < 0.3) score += 0.02; // hysteresis
    // (dropping in behind one horse is a length given for the ground; before the closing stretch a rider does that readily)
    const crossCost = finalDrive ? 1.5 * (1 - 0.6 * p.riskTolerance) : 0.5 + 0.4 * (1 - p.riskTolerance);
    if (!feasible) score -= i.early ? 10 : crossCost + 0.6 * (crossed - 1);
    // 斜行: out of the gate a rider crosses over only with a clear couple of lengths in front of the horse he moves across
    if (i.early && Math.abs(shift) > 0.3 && clear < 2 * i.bodyLength) score -= 10;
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
