import type { RunningStyle } from '../horse/HorseAttributes';
import type { HorseProfile } from '../physics/HorseProfile';
import type { StaminaModel } from '../physics/StaminaModel';
import type { RiderFeedback } from '../controller/PlayerController';
import { plannedKickDistance, targetRankFraction, type Personality } from './PersonalityModel';

export type TacticalPhase = 'break' | 'position' | 'kick';

/**
 * Even pace (m/s) this horse could hold over the distance while keeping
 * `keep` of its reserve for the finish — what a trainer/jockey "knows" about
 * the horse. Bisection on the stamina model (flat, firm, no 掛かり).
 */
export function evenPaceSpeed(stamina: StaminaModel, p: HorseProfile, distance: number, keep = 0.15, overhead = 1.12): number {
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
    let restrain = 0.08 + 0.3 * this.temperamentN + 0.3 * Math.max(0, keen - 0.35) - 0.8 * error;
    let push = 0;
    restrain += 0.2 * (0.5 - this.paceIntent);
    if (error > 0.25 && remaining > this.kickDistance + 400) {
      push = 0.25 * this.p.aggression;
      restrain = 0;
    }
    if (i.isLeading && Number.isFinite(this.leadPace)) {
      // Setting the pace: ride to a judged tempo instead of just holding.
      const err = i.speed - this.leadPace;
      restrain = err > 0 ? Math.min(0.7, 0.25 * err + 0.3 * Math.max(0, keen - 0.35)) : 0;
      push = err < -0.4 ? Math.min(0.3, -0.15 * err) : 0;
    } else if (this.style === 'front' && this.paceIntent > 0.55) {
      // 逃げ宣言: contest the lead, or keep the tempo up once in front.
      if (!i.isLeading) {
        push = Math.max(push, 0.4 * this.paceIntent);
        restrain = 0;
      } else {
        restrain = Math.max(0, restrain - 0.25 * this.paceIntent);
      }
    }
    // Stay in touch: don't drop off the horse in front (lose cover and slipstream).
    if (!i.isLeading && i.clearAhead > 5 && i.clearAhead < 30 && error > -0.2) {
      restrain = Math.min(restrain, 0.08 + 0.3 * Math.max(0, keen - 0.5));
      if (i.clearAhead > 12) push = Math.max(push, 0.1);
    }
    restrain = Math.min(0.65, Math.max(0, restrain));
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
