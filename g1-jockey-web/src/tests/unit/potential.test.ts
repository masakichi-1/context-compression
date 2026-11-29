import { describe, expect, it } from 'vitest';
import { developHorse } from '../../career/CareerManager';
import { generateHorse } from '../../career/CareerWorld';
import { RandomGenerator } from '../../core/RandomGenerator';

const horse = () => generateHorse(new RandomGenerator('p'), 3, 'c1', 3, [{ id: 'o' } as never], [{ id: 't' } as never], new Set());

describe('潜在能力 (Phase 10-E)', () => {
  it('every generated horse has a hidden potential between 0 and 12 points, none developed yet', () => {
    for (let i = 1; i < 60; i++) {
      const h = generateHorse(new RandomGenerator(`p${i}`), i, 'c1', 3, [{ id: 'o' } as never], [{ id: 't' } as never], new Set());
      expect(h.potential!).toBeGreaterThanOrEqual(0);
      expect(h.potential!).toBeLessThanOrEqual(12);
      expect(h.developed).toBe(0);
    }
  });

  it('a good ride in the better half draws it out; a poor ride or a back place does not', () => {
    const h = horse();
    h.potential = 5;
    const before = h.peak.speed;
    expect(developHorse(h, 50, 1, 12)).toBe(0);
    expect(developHorse(h, 90, 11, 12)).toBe(0);
    expect(developHorse(h, null, 1, 12)).toBe(0);
    expect(h.peak.speed).toBe(before);
    const g = developHorse(h, 90, 2, 12);
    expect(g).toBeGreaterThan(0.4);
    expect(h.peak.speed).toBeCloseTo(before + g, 1);
    expect(h.developed).toBeCloseTo(g, 1);
  });

  it('stops at what the horse has in it, and a horse with none never improves', () => {
    const h = horse();
    h.potential = 1;
    let total = 0;
    for (let i = 0; i < 10; i++) total += developHorse(h, 100, 1, 12);
    expect(total).toBeCloseTo(1, 1);
    const none = horse();
    none.potential = 0;
    expect(developHorse(none, 100, 1, 12)).toBe(0);
    const old = horse();
    delete old.potential; // an older save
    expect(developHorse(old, 100, 1, 12)).toBe(0);
  });
});
