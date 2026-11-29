import { describe, expect, it } from 'vitest';
import { restlessness, trendOf, trendScale, wobble } from '../../ui/HUD/feelDial';

describe('the 手応え dial (Phase 10-E)', () => {
  it('the wobble comes from temper and unsteadiness: a settled, balanced horse is still, a keen or unbalanced one shakes', () => {
    const calm = restlessness({ composure: 0.95, balance: 1, temperament: 0.3 });
    const keen = restlessness({ composure: 0.3, balance: 1, temperament: 0.9 });
    const wobbly = restlessness({ composure: 0.95, balance: 0.4, temperament: 0.3 });
    expect(wobble(calm).amp).toBe(0);
    expect(wobble(keen).amp).toBeGreaterThan(0.03);
    expect(wobble(wobbly).amp).toBeGreaterThan(0);
    expect(keen).toBeGreaterThan(wobbly);
    // more unsettled: bigger and quicker
    expect(wobble(0.9).amp).toBeGreaterThan(wobble(0.3).amp);
    expect(wobble(0.9).period).toBeLessThan(wobble(0.3).period);
    for (const r of [0, 0.5, 1]) expect(wobble(r).period).toBeGreaterThan(0.4);
  });

  it('the circle swells as the feel recovers and shrinks as it drains, and is steady when it does not change', () => {
    expect(trendScale(0)).toBe(1);
    expect(trendScale(0.2)).toBeGreaterThan(1.1);
    expect(trendScale(-0.2)).toBeLessThan(0.9);
    expect(trendScale(5)).toBeLessThanOrEqual(1.14 + 1e-9);
    expect(trendScale(-5)).toBeGreaterThanOrEqual(0.86 - 1e-9);
  });

  it('the trend follows the feel and fades when it stops changing', () => {
    let ema = 0;
    let feel = 0.8;
    for (let i = 0; i < 20; i++) {
      const next = feel - 0.01; // draining
      ema = trendOf(ema, feel, next, 0.1);
      feel = next;
    }
    expect(ema).toBeLessThan(-0.05);
    for (let i = 0; i < 60; i++) ema = trendOf(ema, feel, feel, 0.1);
    expect(Math.abs(ema)).toBeLessThan(0.01);
    expect(trendOf(0.3, 0.5, 0.9, 0)).toBe(0.3); // no time, no change
  });
});
