/**
 * Wall-clock abstraction. The time source is injectable so tests and
 * headless simulation can run without real time.
 */
export type TimeSource = () => number; // milliseconds

export const performanceTimeSource: TimeSource = () =>
  typeof performance !== 'undefined' ? performance.now() : Date.now();

export class GameClock {
  private last: number | null = null;
  private paused = false;
  /** Multiplier applied to real elapsed time (slow motion, fast forward). */
  timeScale = 1;

  constructor(private readonly now: TimeSource = performanceTimeSource) {}

  /** Returns scaled elapsed seconds since the previous tick (0 on first tick / while paused). */
  tick(): number {
    const t = this.now();
    if (this.last === null || this.paused) {
      this.last = t;
      return 0;
    }
    const dt = Math.max(0, (t - this.last) / 1000);
    this.last = t;
    return dt * this.timeScale;
  }

  pause(): void {
    this.paused = true;
  }

  resume(): void {
    this.paused = false;
    this.last = null;
  }

  get isPaused(): boolean {
    return this.paused;
  }
}
