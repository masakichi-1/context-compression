import type { RaceConfig } from '../config/RaceConfig';
import type { HorseRaceState } from '../core/Types';

/** Spatial relations of one horse to the field, in (courseProgress, lane) space. */
export interface PackInfo {
  /** Nearest horse ahead in the same path (|Δlane| < laneOverlap), or −1. */
  aheadIndex: number;
  /** Clear gap to it (m, nose to tail); Infinity if none. */
  clearAhead: number;
  /** Nearest horse behind (any lane), distance in progress (m); Infinity if none. */
  gapBehindAny: number;
  /** Horses alongside (|Δs| < bodyLength, |Δlane| < 2.5). */
  alongside: number;
  /** Free lateral room on the rail side / outside before touching a horse or rail (m). */
  roomIn: number;
  roomOut: number;
  /** In the path of a close horse ahead with no lateral room on either side. */
  isBlocked: boolean;
  /** Passing a horse alongside. */
  isOvertaking: boolean;
}

/**
 * Computes pack relations for all horses. O(n²) — n ≤ 18, so ~300 pairs.
 * `active[i] = false` excludes a horse (e.g. finished) from interactions.
 */
export function computePack(
  states: readonly HorseRaceState[],
  active: readonly boolean[],
  trackWidth: number,
  cfg: RaceConfig,
  railClearance: number,
): PackInfo[] {
  const n = states.length;
  const out: PackInfo[] = [];
  for (let i = 0; i < n; i++) {
    const a = states[i]!;
    let aheadIndex = -1;
    let clearAhead = Infinity;
    let gapBehindAny = Infinity;
    let alongside = 0;
    let roomIn = a.lane - railClearance;
    let roomOut = trackWidth - railClearance - a.lane;
    let isOvertaking = false;
    if (active[i]) {
      for (let j = 0; j < n; j++) {
        if (j === i || !active[j]) continue;
        const b = states[j]!;
        const ds = b.courseProgress - a.courseProgress;
        const dd = b.lane - a.lane;
        if (ds > 0 && Math.abs(dd) < cfg.laneOverlap) {
          const clear = ds - cfg.bodyLength;
          if (clear < clearAhead) {
            clearAhead = clear;
            aheadIndex = j;
          }
        }
        if (ds < 0 && -ds < gapBehindAny) gapBehindAny = -ds;
        if (Math.abs(ds) < cfg.bodyLength) {
          if (Math.abs(dd) < 2.5) alongside++;
          // lateral room: horses overlapping longitudinally limit sideways movement
          if (dd < 0) roomIn = Math.min(roomIn, -dd - cfg.bodyWidth);
          else roomOut = Math.min(roomOut, dd - cfg.bodyWidth);
          if (ds > -cfg.bodyLength && ds < 1 && a.speed > b.speed + 0.2 && Math.abs(dd) < 3) isOvertaking = true;
        }
      }
    }
    // Boxed in: a close horse ahead and not enough sideways room (one lane-overlap) to pull out either way.
    const isBlocked = aheadIndex >= 0 && clearAhead < cfg.blockLookahead && roomIn < cfg.laneOverlap && roomOut < cfg.laneOverlap;
    out.push({
      aheadIndex,
      clearAhead,
      gapBehindAny,
      alongside,
      roomIn: Math.max(0, roomIn),
      roomOut: Math.max(0, roomOut),
      isBlocked,
      isOvertaking,
    });
  }
  return out;
}
