/** 着差 labels from a margin in lengths (1 馬身 ≈ 2.4 m). */
export const LENGTH_M = 2.4;

export function marginLabel(lengths: number): string {
  if (lengths < 0.02) return '同着';
  if (lengths < 0.1) return 'ハナ';
  if (lengths < 0.2) return 'アタマ';
  if (lengths < 0.35) return 'クビ';
  if (lengths < 0.6) return '1/2';
  if (lengths < 0.85) return '3/4';
  if (lengths > 10) return '大差';
  if (lengths < 2.6) {
    const q = Math.round(lengths * 4) / 4;
    const whole = Math.floor(q);
    const frac = q - whole;
    const f = frac === 0.25 ? ' 1/4' : frac === 0.5 ? ' 1/2' : frac === 0.75 ? ' 3/4' : '';
    return `${whole}${f}`;
  }
  return String(Math.round(lengths));
}

export interface FinishRecord {
  index: number;
  time: number;
  /** Speed at the line (m/s). */
  speed: number;
}

/**
 * Records finishers with the crossing time interpolated inside the step
 * (spec §16-1 着順判定). Order is by time; exact ties keep crossing order.
 */
export class FinishJudge {
  private readonly records: FinishRecord[] = [];
  private readonly seen = new Set<number>();

  constructor(readonly distance: number) {}

  /** Call after each step with the progress before and after. Returns true if this horse just finished. */
  check(index: number, before: number, after: number, tAfter: number, dt: number, speed: number): boolean {
    if (this.seen.has(index) || after < this.distance) return false;
    const frac = after > before ? (this.distance - before) / (after - before) : 1;
    this.records.push({ index, time: tAfter - dt + Math.min(1, Math.max(0, frac)) * dt, speed });
    this.seen.add(index);
    return true;
  }

  has(index: number): boolean {
    return this.seen.has(index);
  }

  get count(): number {
    return this.records.length;
  }

  ordered(): (FinishRecord & { margin: string; lengthsBehindPrev: number })[] {
    const sorted = [...this.records].sort((a, b) => a.time - b.time);
    return sorted.map((r, i) => {
      if (i === 0) return { ...r, margin: '', lengthsBehindPrev: 0 };
      const prev = sorted[i - 1]!;
      const lengths = ((r.time - prev.time) * r.speed) / LENGTH_M;
      return { ...r, margin: marginLabel(lengths), lengthsBehindPrev: lengths };
    });
  }
}
