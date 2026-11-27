import type { RidingConfig } from '../config/RidingConfig';

/**
 * リズム操作 (spec §6-2). Tracks the horse's stride phase (0..1, 0 = the moment
 * a push should land) by integrating the *current* stride frequency, so the
 * target timing drifts as the horse accelerates or tires — the rider has to
 * watch the horse, not a fixed metronome.
 *
 * `sync` (0..1) is a running average of stroke quality. Without manual strokes
 * it decays to an automatic level set by the rider's rhythm skill.
 */
export class RhythmController {
  phase = 0;
  sync: number;
  private t = 0;
  private lastStroke = -Infinity;
  readonly autoSync: number;

  constructor(
    private readonly cfg: RidingConfig,
    rhythmSkillN: number,
  ) {
    this.autoSync = cfg.autoRhythmBase + cfg.autoRhythmSkill * rhythmSkillN;
    this.sync = this.autoSync;
  }

  /** Stroke quality for a stroke made at the given phase: 1 on the beat, 0 half a stride off. */
  static strokeQuality(phase: number): number {
    return 0.5 + 0.5 * Math.cos(2 * Math.PI * phase);
  }

  update(dt: number, strideFrequency: number, pushStroke: boolean): void {
    this.t += dt;
    this.phase = (this.phase + strideFrequency * dt) % 1;
    const c = this.cfg;
    if (pushStroke && strideFrequency > 0) {
      let q = RhythmController.strokeQuality(this.phase);
      const period = 1 / strideFrequency;
      if (this.t - this.lastStroke < c.rhythmMinInterval * period) q *= 0.3; // rushed / mashing
      this.sync += c.rhythmLearn * (q - this.sync);
      this.lastStroke = this.t;
    } else if (this.t - this.lastStroke > c.rhythmTimeout) {
      this.sync += (this.autoSync - this.sync) * Math.min(1, dt / 0.8);
    }
  }

  /** Fraction of the push actually transmitted. */
  get pushEfficiency(): number {
    const lo = this.cfg.rhythmMinEfficiency;
    return lo + (1 - lo) * this.sync;
  }

  /** Metabolic multiplier delta while pushing: cheaper in rhythm, dearer out of it. */
  metabolicDelta(push: number): number {
    return push * this.cfg.rhythmCost * (this.cfg.rhythmNeutral - this.sync);
  }
}
