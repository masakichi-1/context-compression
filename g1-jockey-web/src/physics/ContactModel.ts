import type { RaceConfig } from '../config/RaceConfig';
import type { HorseRaceState } from '../core/Types';

/**
 * Horse-to-horse interaction (spec §4-7). Horses are rectangles of
 * bodyLength × bodyWidth in (progress, lane) space.
 *
 * 1. Before the step: `blockingSpeedLimit` — a horse with a horse directly
 *    ahead is limited to that horse's speed plus a margin that shrinks as the
 *    gap closes, so it checks instead of running into it.
 * 2. After the step: `resolve` — remaining overlaps are separated (sideways
 *    for horses alongside, backwards for nose-to-tail) with velocities
 *    clamped, never bounced. Each contact costs a little balance and speed.
 */
/** Lateral closing speed (m/s) above which a contact counts as one horse moving onto the other. */
export const FAULT_APPROACH = 0.5;

export class ContactModel {
  contacts = 0;

  constructor(private readonly cfg: RaceConfig) {}

  blockingSpeedLimit(follower: HorseRaceState, leader: HorseRaceState | undefined, clearAhead: number): number {
    if (!leader || !Number.isFinite(clearAhead)) return Infinity;
    const c = this.cfg;
    if (clearAhead >= c.blockLookahead) return Infinity;
    const slack = clearAhead - c.followGap;
    return Math.max(0, leader.speed + c.approachGain * slack);
  }

  /**
   * Separates overlapping pairs in place. Returns per-horse contact flags.
   * `minLane` / `maxLane` are the rail limits for the horse centre-line.
   */
  resolve(states: HorseRaceState[], active: readonly boolean[], minLane: number, maxLane: number, onFault?: (offender: number, victim: number, approach: number) => void): boolean[] {
    const c = this.cfg;
    const touched = states.map(() => false);
    const idx = [...states.keys()].filter((i) => active[i]);
    for (let iter = 0; iter < 8; iter++) {
      // Re-sort every pass: separations move horses.
      idx.sort((x, y) => states[x]!.courseProgress - states[y]!.courseProgress);
      let any = false;
      for (let oi = 0; oi < idx.length; oi++) {
        const i = idx[oi]!;
        for (let oj = oi + 1; oj < idx.length; oj++) {
          const j = idx[oj]!;
          const a = states[i]!; // behind (or level)
          const b = states[j]!; // ahead
          const ds = b.courseProgress - a.courseProgress;
          if (ds >= c.bodyLength) break;
          const dd = b.lane - a.lane;
          const penD = c.bodyWidth - Math.abs(dd);
          if (penD <= 1e-9) continue;
          const penS = c.bodyLength - ds;
          any = true;
          // Separate along the axis of least relative penetration.
          if (penD / c.bodyWidth <= penS / c.bodyLength) {
            const sign = dd >= 0 ? 1 : -1;
            if (onFault) {
              // who moved over onto whom: the one closing the gap faster (m/s) is at fault if it was closing at a real rate
              const approachA = sign * a.lateralVelocity;
              const approachB = -sign * b.lateralVelocity;
              const top = Math.max(approachA, approachB);
              if (top > FAULT_APPROACH && !touched[i] && !touched[j]) (approachA >= approachB ? onFault(i, j, top) : onFault(j, i, top));
            }
            let pushA = penD / 2;
            let pushB = penD / 2;
            const aOut = a.lane - sign * pushA;
            const bOut = b.lane + sign * pushB;
            if (aOut < minLane || aOut > maxLane) {
              pushA = Math.max(0, sign > 0 ? a.lane - minLane : maxLane - a.lane);
              pushB = penD - pushA;
            } else if (bOut < minLane || bOut > maxLane) {
              pushB = Math.max(0, sign > 0 ? maxLane - b.lane : b.lane - minLane);
              pushA = penD - pushB;
            }
            a.lane = clamp(a.lane - sign * pushA, minLane, maxLane);
            b.lane = clamp(b.lane + sign * pushB, minLane, maxLane);
            if (sign * a.lateralVelocity > 0) a.lateralVelocity = 0;
            if (sign * b.lateralVelocity < 0) b.lateralVelocity = 0;
          } else {
            // nose to tail: the follower is held back behind the leader
            a.courseProgress = b.courseProgress - c.bodyLength;
            a.speed = Math.min(a.speed, b.speed);
          }
          if (!touched[i]) this.applyContact(a);
          if (!touched[j]) this.applyContact(b);
          touched[i] = touched[j] = true;
        }
      }
      if (!any) break;
    }
    return touched;
  }

  private applyContact(s: HorseRaceState): void {
    this.contacts++;
    s.balance = Math.max(0, s.balance - this.cfg.contactBalanceLoss);
    s.speed *= 1 - this.cfg.contactSpeedLoss;
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
