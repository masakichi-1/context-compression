import type { TrackGeometry } from './TrackGeometry';

/**
 * 障害: the obstacles of a steeplechase, placed on the straights of a loop (the inner turf course): one about every 140 m,
 * not on a bend and not in the last 130 m before the post. Pure geometry, so the picture and the race agree.
 */
export const JUMP_SPACING = 140;
/** No obstacle this close before the finish line (m). */
export const JUMP_CLEAR_BEFORE_FINISH = 130;

export function jumpLoopPositions(geometry: TrackGeometry, finishLine: number): number[] {
  const L = geometry.length;
  const out: number[] = [];
  for (let s = JUMP_SPACING / 2; s < L; s += JUMP_SPACING) {
    // a straight: no turning here and none a few strides on either side
    const straight = [-15, 0, 15].every((d) => geometry.sample(s + d).railRadius === null);
    if (!straight) continue;
    // not just before the post
    const toFinish = (finishLine - s + L) % L;
    if (toFinish < JUMP_CLEAR_BEFORE_FINISH) continue;
    out.push(Math.round(s * 10) / 10);
  }
  return out;
}

/**
 * The race progress values (m from the start) at which a runner meets an obstacle: each obstacle of the loop at every lap of
 * the race, but none in the first 150 m and none in the last stretch.
 */
export function jumpProgress(loopPositions: readonly number[], startLoopS: number, loopLength: number, distance: number): number[] {
  const out: number[] = [];
  for (const pos of loopPositions) {
    let p = (((pos - startLoopS) % loopLength) + loopLength) % loopLength;
    for (; p < distance - JUMP_CLEAR_BEFORE_FINISH; p += loopLength) if (p > 150) out.push(p);
  }
  return out.sort((a, b) => a - b);
}
