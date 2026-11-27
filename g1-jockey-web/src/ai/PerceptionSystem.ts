import type { RandomGenerator } from '../core/RandomGenerator';
import type { HorseRaceState } from '../core/Types';

/** What an AI jockey sees of another horse, relative to itself (noisy). */
export interface PerceivedHorse {
  index: number;
  /** Progress difference (m), + = ahead. */
  ds: number;
  /** Lane difference (m), + = further out. */
  dd: number;
  speed: number;
}

export interface PerceptionLimits {
  ahead: number;
  behind: number;
  lateral: number;
}

export const DEFAULT_PERCEPTION: PerceptionLimits = { ahead: 30, behind: 8, lateral: 10 };

/**
 * Perception layer (spec §7-2, §7-6). Only horses within view are seen, and
 * distances/speeds carry noise that shrinks with the jockey's perception skill.
 * The AI never reads other riders' inputs or future states.
 */
export function perceive(
  selfIndex: number,
  states: readonly HorseRaceState[],
  active: readonly boolean[],
  perceptionN: number,
  rng: RandomGenerator,
  limits: PerceptionLimits = DEFAULT_PERCEPTION,
): PerceivedHorse[] {
  const me = states[selfIndex]!;
  const noise = 0.4 * (1 - perceptionN);
  const out: PerceivedHorse[] = [];
  for (let j = 0; j < states.length; j++) {
    if (j === selfIndex || !active[j]) continue;
    const o = states[j]!;
    const ds = o.courseProgress - me.courseProgress;
    const dd = o.lane - me.lane;
    if (ds > limits.ahead || ds < -limits.behind || Math.abs(dd) > limits.lateral) continue;
    out.push({
      index: j,
      ds: ds + rng.gaussian(0, noise),
      dd: dd + rng.gaussian(0, noise * 0.5),
      speed: o.speed + rng.gaussian(0, noise * 0.5),
    });
  }
  return out;
}
