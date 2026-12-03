import type { SimulationSystem } from '../core/GameEngine';
import type { HorseGait, HorseRaceState } from '../core/Types';

/** Render-relevant copy of one horse at one sim tick. */
export interface HorseSnapshot {
  x: number;
  y: number;
  z: number;
  heading: number;
  speed: number;
  /** Stride phase 0..1 (0 = moment a push should land). */
  phase: number;
  strideFrequency: number;
  strideLength: number;
  gait: HorseGait;
  fatigue: number;
  composure: number;
  effort: number;
}

const TWO_PI = Math.PI * 2;

export function captureSnapshot(s: Readonly<HorseRaceState>, phase: number): HorseSnapshot {
  return {
    x: s.position.x,
    y: s.position.y + (s.jumpH ?? 0),
    z: s.position.z,
    heading: s.heading,
    speed: s.speed,
    phase,
    strideFrequency: s.strideFrequency,
    strideLength: s.strideLength,
    gait: s.gait,
    fatigue: s.fatigue,
    composure: s.composure,
    effort: s.currentEffort,
  };
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Shortest-path interpolation for an angle (rad) or a cyclic phase (period). */
export function lerpCyclic(a: number, b: number, t: number, period: number): number {
  let d = (b - a) % period;
  if (d > period / 2) d -= period;
  if (d < -period / 2) d += period;
  const v = a + d * t;
  return ((v % period) + period) % period;
}

export function interpolateSnapshot(a: HorseSnapshot, b: HorseSnapshot, t: number): HorseSnapshot {
  return {
    x: lerp(a.x, b.x, t),
    y: lerp(a.y, b.y, t),
    z: lerp(a.z, b.z, t),
    heading: lerpCyclic(a.heading, b.heading, t, TWO_PI),
    speed: lerp(a.speed, b.speed, t),
    phase: lerpCyclic(a.phase, b.phase, t, 1),
    strideFrequency: lerp(a.strideFrequency, b.strideFrequency, t),
    strideLength: lerp(a.strideLength, b.strideLength, t),
    gait: t < 0.5 ? a.gait : b.gait,
    fatigue: lerp(a.fatigue, b.fatigue, t),
    composure: lerp(a.composure, b.composure, t),
    effort: lerp(a.effort, b.effort, t),
  };
}

/**
 * Keeps the previous and current tick of every horse so the renderer can
 * interpolate with the engine's alpha (spec §3-1: render rate ≠ sim rate).
 * Register it with the engine AFTER the race system: it records the state
 * the race has just produced. It only reads simulation state.
 */
export class SnapshotBuffer implements SimulationSystem {
  private prev: HorseSnapshot[] = [];
  private curr: HorseSnapshot[] = [];

  constructor(
    private readonly states: readonly HorseRaceState[],
    private readonly phaseOf: (index: number) => number,
  ) {
    this.curr = this.capture();
    this.prev = this.curr;
  }

  private capture(): HorseSnapshot[] {
    return this.states.map((s, i) => captureSnapshot(s, this.phaseOf(i)));
  }

  simStep(): void {
    this.prev = this.curr;
    this.curr = this.capture();
  }

  /** Interpolated view at fraction `alpha` between the previous and the current tick. */
  sample(alpha: number): HorseSnapshot[] {
    const t = Math.min(1, Math.max(0, alpha));
    return this.curr.map((c, i) => interpolateSnapshot(this.prev[i] ?? c, c, t));
  }
}
