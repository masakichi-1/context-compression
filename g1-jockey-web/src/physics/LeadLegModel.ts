export type Lead = 'left' | 'right';

/**
 * 手前 (the leading leg of the gallop), Phase 10-E. A horse in a bend wants to lead with its inside leg (on a
 * left-handed course the left); on the straights it changes to the other leg after a few seconds to rest the first,
 * and changes back for the next bend. The change (手前替え) is the horse's own: the rider does not ask for it. It
 * takes a moment, shorter for a balanced, handy horse, and while the horse is on the wrong leg in a bend, or in the
 * middle of changing, it cannot hold the turn quite as well (a small loss of grip).
 *
 * No randomness: the same horse changes at the same places in every race.
 */
export class LeadLegModel {
  lead: Lead;
  /** Seconds left of a change in progress (0 = not changing). */
  private remaining = 0;
  private target: Lead;
  private reaction = 0;
  private straightFor = 0;
  /** Seconds the horse needs to change, and to notice that it should. */
  private readonly duration: number;
  private readonly notice: number;

  /** `agility` 0..1: how balanced and handy the horse is. */
  constructor(
    readonly inside: Lead,
    agility: number,
  ) {
    this.lead = 'right';
    this.target = this.lead;
    this.duration = 0.45 + 0.9 * (1 - agility);
    this.notice = 0.15 + 0.35 * (1 - agility);
  }

  get changing(): boolean {
    return this.remaining > 0;
  }

  private outside(): Lead {
    return this.inside === 'left' ? 'right' : 'left';
  }

  /** Advance by dt; returns the factor to multiply the horse's cornering grip by. */
  update(dt: number, curvature: number, speed: number): number {
    if (speed < 6) return 1; // walking or standing: no gallop lead
    const inBend = curvature > 1e-4;
    if (inBend) this.straightFor = 0;
    else this.straightFor += dt;
    const wanted: Lead = inBend ? this.inside : this.straightFor > 3 ? this.outside() : this.lead;
    if (this.remaining > 0) {
      this.remaining -= dt;
      if (this.remaining <= 0) {
        this.remaining = 0;
        this.lead = this.target;
      }
    } else if (wanted !== this.lead) {
      this.reaction += dt;
      if (this.reaction >= this.notice) {
        this.reaction = 0;
        this.target = wanted;
        this.remaining = this.duration;
      }
    } else this.reaction = 0;
    if (!inBend) return 1;
    return this.lead !== this.inside || this.remaining > 0 ? 0.95 : 1;
  }
}
