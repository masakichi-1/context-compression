/**
 * Tracks place changes to count overtakes per horse (spec §8 追い抜き).
 * Sampled at a low rate to ignore jitter between horses level with each other.
 */
export class OvertakingSystem {
  private prev: number[] | null = null;
  readonly overtakes: number[];
  readonly overtaken: number[];

  constructor(n: number) {
    this.overtakes = new Array(n).fill(0);
    this.overtaken = new Array(n).fill(0);
  }

  /** ranks[i] = 1-based place of horse i. */
  sample(ranks: readonly number[]): void {
    if (this.prev) {
      for (let i = 0; i < ranks.length; i++) {
        const d = this.prev[i]! - ranks[i]!;
        if (d > 0) this.overtakes[i]! += d;
        else if (d < 0) this.overtaken[i]! -= d;
      }
    }
    this.prev = [...ranks];
  }
}
