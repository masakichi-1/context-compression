/**
 * Accumulator-based fixed timestep (spec §3-1).
 * - Simulation always advances in exact `step` increments.
 * - When the frame is late, it catches up with several steps,
 *   but never more than `maxStepsPerFrame` (excess time is dropped,
 *   preventing the "spiral of death").
 */
export interface FixedStepResult {
  steps: number;
  /** Interpolation factor 0..1 between the previous and current sim state, for rendering. */
  alpha: number;
  /** Seconds of simulation time discarded because of the step cap. */
  droppedTime: number;
}

export class FixedTimeStep {
  private accumulator = 0;
  readonly step: number;

  constructor(
    readonly hz: number,
    readonly maxStepsPerFrame = 8,
  ) {
    if (!(hz > 0)) throw new Error(`FixedTimeStep: hz must be > 0 (got ${hz})`);
    if (!(maxStepsPerFrame >= 1)) throw new Error('FixedTimeStep: maxStepsPerFrame must be >= 1');
    this.step = 1 / hz;
  }

  advance(frameDt: number, onStep: (dt: number) => void): FixedStepResult {
    if (!Number.isFinite(frameDt) || frameDt < 0) {
      throw new Error(`FixedTimeStep: invalid frameDt ${frameDt}`);
    }
    this.accumulator += frameDt;
    let steps = 0;
    // Small epsilon avoids losing a step to floating point error (e.g. 3 × 1/60).
    const eps = 1e-9;
    while (this.accumulator + eps >= this.step && steps < this.maxStepsPerFrame) {
      onStep(this.step);
      this.accumulator -= this.step;
      steps++;
    }
    let droppedTime = 0;
    if (this.accumulator + eps >= this.step) {
      // Still behind after the cap: drop whole steps, keep the fractional remainder.
      const whole = Math.floor((this.accumulator + eps) / this.step);
      const remainder = Math.max(0, this.accumulator - whole * this.step);
      droppedTime = this.accumulator - remainder;
      this.accumulator = remainder;
    }
    if (this.accumulator < 0) this.accumulator = 0;
    return { steps, alpha: this.accumulator / this.step, droppedTime };
  }

  reset(): void {
    this.accumulator = 0;
  }
}
