import type { RunningStyle } from '../horse/HorseAttributes';
import type { HorseProfile } from '../physics/HorseProfile';
import type { StaminaModel } from '../physics/StaminaModel';
import type { RiderFeedback } from '../controller/PlayerController';
import { plannedKickDistance, targetRankFraction, type Personality } from './PersonalityModel';

export type TacticalPhase = 'break' | 'position' | 'kick';

/** Mid-race cruising speed as a fraction of the horse's even pace, by running style. */
export const STYLE_CRUISE: Record<RunningStyle, number> = { front: 1.0, stalker: 0.99, midpack: 0.985, closer: 0.98 };

/**
 * Cruising pace (m/s) this horse could hold over the distance while keeping
 * `keep` of its reserve for the run home — what a trainer/jockey "knows" about
 * the horse. Bisection on the stamina model, with an `overhead` allowance for
 * real-race costs (some 掛かり, bends, steering, the start).
 */
export function evenPaceSpeed(stamina: StaminaModel, p: HorseProfile, distance: number, keep = 0.3, overhead = 1.2): number {
  let lo = p.criticalSpeed * 0.8;
  let hi = p.vMax;
  for (let k = 0; k < 40; k++) {
    const v = (lo + hi) / 2;
    const used = (stamina.drainRate({ speed: v, acceleration: 0, costFactor: 1, corneringLoad: 0, metabolicMultiplier: overhead }) * distance) / v;
    if (used <= p.reserve * (1 - keep)) lo = v;
    else hi = v;
  }
  return lo;
}

export interface TacticalInput {
  /** Distance to the nearest horse ahead in any lane (m); Infinity if none. */
  gapAhead?: number;
  remaining: number;
  distance: number;
  /** Approximate own place as a fraction (0 = leading). */
  rankFraction: number;
  /** Current speed (m/s). */
  speed: number;
  /** No horse ahead — plainly visible, so not subject to perception noise. */
  isLeading: boolean;
  /** Clear gap to the horse directly ahead in the same path (m); Infinity if none. */
  clearAhead: number;
  fb: RiderFeedback;
  isBlocked: boolean;
}

export interface TacticalDecision {
  phase: TacticalPhase;
  restrain: number;
  push: number;
  /** Wants to gain ground (go for gaps). */
  wantProgress: boolean;
  /** Whip interval (s) or null. */
  whipEvery: number | null;
}

/**
 * Tactical layer (spec §7-3): where to be in the field, how hard to hold,
 * and when to make the move. The kick point comes from the horse's
 * profile and the jockey's style, shifted per race by a fixed random jitter
 * (no AI times every race perfectly) and adjusted by the felt 手応え.
 */
export class TacticalPlanner {
  readonly targetRank: number;
  readonly kickDistance: number;
  private kicking = false;

  constructor(
    readonly style: RunningStyle,
    readonly p: Personality,
    readonly temperamentN: number,
    enduranceN: number,
    burstN: number,
    jitter: number,
    /** Per-race intention to force the pace (0..1). */
    readonly paceIntent = 0.5,
    /** Speed the jockey aims for when setting the pace (m/s); NaN = no pace judgement. */
    readonly leadPace = NaN,
  ) {
    this.targetRank = targetRankFraction(style, p);
    this.kickDistance = Math.max(250, plannedKickDistance(style, p, enduranceN, burstN) + jitter);
  }

  decide(i: TacticalInput): TacticalDecision {
    const { remaining, fb } = i;
    const elapsedDist = i.distance - remaining;

    // When to go: earlier with a strong feel, later when the horse feels empty.
    if (!this.kicking) {
      const k = this.kickDistance;
      if (remaining <= k * 1.25 && fb.handFeel > 0.72) this.kicking = true;
      else if (remaining <= k && fb.handFeel >= 0.35) this.kicking = true;
      else if (remaining <= k * 0.6) this.kicking = true;
    }
    if (this.kicking) {
      return {
        phase: 'kick',
        restrain: 0,
        push: 1,
        wantProgress: true,
        whipEvery: remaining < 320 ? 3 - 1.5 * this.p.aggression : null,
      };
    }

    // Break: get away from the gate; front-runners press for the lead.
    if (elapsedDist < 150) {
      const press = (this.style === 'front' ? 0.5 + 0.3 * this.p.aggression : 0.15) * (1 - 0.6 * this.temperamentN);
      return { phase: 'break', restrain: 0, push: press, wantProgress: this.style === 'front', whipEvery: null };
    }

    // Position: hold the target place, settling the horse.
    const error = i.rankFraction - this.targetRank; // + = behind where we want to be
    const keen = 1 - fb.composure;
    let restrain: number;
    let push = 0;
    if (Number.isFinite(this.leadPace)) {
      // Ride to a cruising tempo: the horse's sustainable pace, eased by running style
      // (a closer saves energy mid-race to use it in the straight), nudged by position.
      const nudge = error > 0.25 ? 0.01 : error < -0.2 ? -0.01 : 0;
      const contest = this.style === 'front' && this.paceIntent > 0.55 && !i.isLeading ? 0.02 * this.paceIntent : 0;
      const target = this.leadPace * (STYLE_CRUISE[this.style] + nudge + contest);
      const err = i.speed - target;
      // Gentle but firm: below the hard-pull threshold, where a horse starts to fight.
      restrain = err > 0 ? 0.15 + 1.1 * err : 0;
      push = err < -0.3 ? Math.min(0.8, -0.3 * err) : 0;
      restrain += 0.3 * Math.max(0, keen - 0.35);
    } else {
      restrain = 0.08 + 0.3 * this.temperamentN + 0.3 * Math.max(0, keen - 0.35) - 0.8 * error + 0.2 * (0.5 - this.paceIntent);
      if (error > 0.25 && remaining > this.kickDistance + 400) {
        push = 0.25 * this.p.aggression;
        restrain = 0;
      }
    }
    // Losing touch altogether (no cover, no slipstream) is not part of any plan.
    if (!i.isLeading && i.clearAhead > 12 && i.clearAhead < 40 && error > -0.2) {
      restrain = Math.min(restrain, 0.08 + 0.3 * Math.max(0, keen - 0.5));
      push = Math.max(push, 0.1);
    }
    // Keep to the field: close up on the horse ahead (a slow pace is a bunched field), but not onto its heels; how far a
    // horse can stay with the pace is its own stamina, so a fast pace strings the field out from the back.
    const gap = i.gapAhead ?? Infinity;
    if (!i.isLeading && Number.isFinite(gap) && error > -0.5) {
      if (gap > 5 && gap < 80) {
        push = Math.max(push, Math.min(this.style === 'closer' ? 0.4 : 0.55, 0.025 * (gap - 5)));
        restrain = Math.min(restrain, 0.06);
      }
    }
    restrain = Math.min(0.7, Math.max(0, restrain));
    return {
      phase: 'position',
      restrain,
      push,
      wantProgress: error > 0.15,
      whipEvery: null,
    };
  }

  get isKicking(): boolean {
    return this.kicking;
  }
}
