import { describe, expect, it } from 'vitest';
import { RandomGenerator } from '../../core/RandomGenerator';
import { parseHorse } from '../../data/Validation';
import { abilitiesFromRating, levelOfRating, ratingFromAbilities } from '../../horse/HorseAttributes';
import { horseRating } from '../../horse/HorseEntity';

const record = (extra: object) => ({
  id: 'r1', name: 'レーティング', sex: 'colt', age: 4, coat: 'bay', dataStatus: 'content',
  aptitudes: { surface: { turf: 80, dirt: 50 }, heavyGoing: 50, distance: { min: 1600, max: 2400 }, runningStyle: 'front' },
  lateralBias: 0, quirks: { idling: 30, whipResponse: 60 }, ...extra,
});

describe('a horse\'s ability as one number (Phase 10-E)', () => {
  it('derives the detailed abilities from the rating: a higher rating gives higher main abilities', () => {
    const lo = abilitiesFromRating(30, 'stalker', 1800, new RandomGenerator('a'));
    const hi = abilitiesFromRating(90, 'stalker', 1800, new RandomGenerator('a'));
    for (const k of ['speed', 'acceleration', 'endurance', 'burst', 'power', 'balance'] as const) expect(hi[k], k).toBeGreaterThan(lo[k]);
    // and is repeatable for the same seed
    expect(abilitiesFromRating(70, 'closer', 2000, new RandomGenerator('x'))).toEqual(abilitiesFromRating(70, 'closer', 2000, new RandomGenerator('x')));
  });

  it('shapes them by style and distance: front-runners have more speed than closers, stayers more endurance', () => {
    const mean = (f: (i: number) => number) => [...Array(60).keys()].reduce((s, i) => s + f(i), 0) / 60;
    const sp = (style: 'front' | 'closer') => mean((i) => abilitiesFromRating(60, style, 1800, new RandomGenerator(`s${i}`)).speed);
    expect(sp('front')).toBeGreaterThan(sp('closer') + 2);
    const en = (d: number) => mean((i) => abilitiesFromRating(60, 'stalker', d, new RandomGenerator(`e${i}`)).endurance);
    expect(en(2800)).toBeGreaterThan(en(1200) + 10);
  });

  it('the rating read back from derived abilities is close to the rating that made them', () => {
    for (const r of [20, 45, 60, 75, 90]) {
      const sum = [...Array(40).keys()].map((i) => ratingFromAbilities(abilitiesFromRating(r, 'midpack', 1800, new RandomGenerator(`k${i}`))));
      const m = sum.reduce((x, y) => x + y, 0) / sum.length;
      expect(Math.abs(m - r), `rating ${r}`).toBeLessThan(5);
    }
    expect(levelOfRating(60)).toBe(60);
  });

  it('a record may give only the rating: its abilities are derived when it is read', () => {
    const h = parseHorse(record({ rating: 72 }));
    expect(h.rating).toBe(72);
    expect(h.abilities.speed).toBeGreaterThan(55);
    expect(Math.abs(horseRating(h) - 72)).toBeLessThan(10);
    // the same record gives the same horse every time
    expect(parseHorse(record({ rating: 72 })).abilities).toEqual(h.abilities);
  });

  it('a record with full abilities is read as it is, and its single number is worked out', () => {
    const abilities = { speed: 60, acceleration: 60, endurance: 60, burst: 60, power: 60, guts: 60, handling: 60, balance: 60, temperament: 50, pitchAptitude: 50, strideAptitude: 50, fatigueResistance: 60 };
    const h = parseHorse(record({ abilities }));
    expect(h.abilities).toEqual(abilities);
    expect(horseRating(h)).toBe(60);
  });
});
