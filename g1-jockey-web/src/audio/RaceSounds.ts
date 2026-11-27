/**
 * Pure sound-design logic (testable without Web Audio): when hoofbeats fall
 * and how loud the crowd is. AudioManager turns these into sound.
 */

/** Footfall phases of the gallop for the four legs (matches the animation offsets). */
export const GALLOP_FOOTFALLS = [0, 0.1, 0.4, 0.5];

/** Footfalls crossed when the stride phase moves from `prev` to `next` (cyclic, 0..1). */
export function footfallsBetween(prev: number, next: number, falls: readonly number[] = GALLOP_FOOTFALLS): number {
  if (prev === next) return 0;
  let n = 0;
  for (const f of falls) {
    if (prev <= next ? f > prev && f <= next : f > prev || f <= next) n++;
  }
  return n;
}

/** Crowd level 0..1: a murmur, rising through the straight to a roar at the line. */
export function crowdLevel(remaining: number, finished: boolean): number {
  if (finished) return 0.55;
  if (remaining > 800) return 0.12;
  if (remaining > 0) return 0.12 + 0.88 * Math.pow(1 - remaining / 800, 1.6);
  return 0.9;
}

/** Hoofbeat loudness by speed (galloping horses are louder). */
export function hoofGain(speed: number): number {
  return Math.min(1, Math.max(0, (speed - 1) / 17)) * 0.5;
}
