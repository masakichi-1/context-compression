import { describe, expect, it } from 'vitest';
import { RandomGenerator } from '../../core/RandomGenerator';
import { FATAL_SHARE, INJURY_SHARE, rollOutcome } from '../../racing/Accidents';

describe('落馬の結果 (Phase 10-G)', () => {
  it('a fall loses the horse in about one case in eight and hurts the rider in most, usually for weeks and sometimes for months', () => {
    const rng = new RandomGenerator('acc');
    const N = 4000;
    let fatal = 0;
    let hurt = 0;
    const weeks: number[] = [];
    for (let i = 0; i < N; i++) {
      const o = rollOutcome(rng);
      if (o.fatal) fatal++;
      if (o.injuryWeeks > 0) {
        hurt++;
        weeks.push(o.injuryWeeks);
      }
    }
    expect(fatal / N).toBeGreaterThan(FATAL_SHARE - 0.03);
    expect(fatal / N).toBeLessThan(FATAL_SHARE + 0.03);
    expect(hurt / N).toBeGreaterThan(INJURY_SHARE - 0.04);
    expect(hurt / N).toBeLessThan(INJURY_SHARE + 0.04);
    expect(Math.min(...weeks)).toBeGreaterThanOrEqual(1);
    expect(Math.max(...weeks)).toBeLessThanOrEqual(40);
    expect(weeks.filter((w) => w <= 4).length / weeks.length).toBeGreaterThan(0.4); // mostly a few weeks
    expect(weeks.filter((w) => w >= 13).length).toBeGreaterThan(0); // and now and then months
  });
});
