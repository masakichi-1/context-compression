import { describe, expect, it } from 'vitest';
import { RandomGenerator } from '../../core/RandomGenerator';
import { CHARACTER_IDS, CHARACTERS, characterOf, raceDayMotivation, randomCharacter, shapeByCharacter } from '../../horse/HorseCharacter';
import { generateHorse } from '../../career/CareerWorld';
import { toHorseData, type WorldHorse } from '../../world/Horses';
import { parseHorse } from '../../data/Validation';
import { runRidden, scriptedRider } from '../../simulation/RiddenRun';
import { BALANCED, TOTO, VETERAN } from '../helpers/fixtures';

describe('horse characters (Phase 10-E)', () => {
  it('random characters cover every kind, and front-runners are keener than closers', () => {
    const rng = new RandomGenerator('chars');
    const count = (style: 'front' | 'closer') => {
      const n: Record<string, number> = {};
      for (let i = 0; i < 3000; i++) {
        const c = randomCharacter(rng, style);
        n[c] = (n[c] ?? 0) + 1;
      }
      return n;
    };
    const f = count('front');
    const c = count('closer');
    for (const id of CHARACTER_IDS) expect(f[id] ?? 0).toBeGreaterThan(0);
    expect(f.keen!).toBeGreaterThan(c.keen! * 2);
    expect(c.lazy!).toBeGreaterThan(f.lazy! * 2);
  });

  it('a character shapes 気性 / 操縦性 / quirks in its own direction, within 0..100', () => {
    const base = generateHorse(new RandomGenerator('b'), 1, 'open', 3, [{ id: 'o' } as never], [{ id: 't' } as never], new Set()).data;
    const keen = shapeByCharacter(base.abilities, base.quirks, 'keen');
    const calm = shapeByCharacter(base.abilities, base.quirks, 'calm');
    expect(keen.abilities.temperament).toBeGreaterThan(calm.abilities.temperament);
    expect(keen.abilities.handling).toBeLessThan(calm.abilities.handling);
    for (const id of CHARACTER_IDS) {
      const s = shapeByCharacter(base.abilities, base.quirks, id);
      for (const v of [s.abilities.temperament, s.abilities.handling, s.abilities.guts, s.quirks.idling, s.quirks.whipResponse]) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(100);
      }
    }
  });

  it('generated career horses and world horses carry a character; the same horse always has the same one', () => {
    const a = generateHorse(new RandomGenerator('x'), 5, 'open', 3, [{ id: 'o' } as never], [{ id: 't' } as never], new Set()).data;
    expect(a.character).toBeDefined();
    expect(characterOf(a)).toBe(a.character);
    const noChar = { id: 'old-1', aptitudes: a.aptitudes } as never;
    expect(characterOf(noChar)).toBe(characterOf(noChar));
    const w = { id: 'h1', name: 'テスト', sex: 'colt', birthYear: 2020, coat: 'bay', rating: 60, growth: 'normal', turf: 70, dirt: 50, jump: 40, bestDistance: 1600, distanceRange: 400, style: 'stalker' } as unknown as WorldHorse;
    expect(toHorseData(w, '2024-06-01').character).toBe(toHorseData(w, '2024-06-01').character);
    expect(parseHorse({ ...a }).character).toBe(a.character);
  });

  it('willingness on the day varies by character and stays in 0..1', () => {
    const rng = new RandomGenerator('m');
    const mean = (id: 'keen' | 'lazy') => Array.from({ length: 500 }, () => raceDayMotivation(id, rng)).reduce((x, y) => x + y, 0) / 500;
    expect(mean('keen')).toBeGreaterThan(mean('lazy'));
    for (const id of CHARACTER_IDS) {
      const v = raceDayMotivation(id, rng);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
    expect(CHARACTERS.keen.name).toBe('気性が激しい');
  });

  it('the willingness of the day is felt in the race: a flat day runs slower than a keen one (same horse, same ride)', () => {
    const run = (motivation: number) =>
      runRidden({ horse: BALANCED, course: TOTO, distance: 2000, going: 'firm', jockey: VETERAN, script: scriptedRider({ restrain: 0.2, kickAt: 400, strokePhaseError: 0 }), sampleEvery: 30, day: { condition: 0.5, motivation } }).finishTime;
    expect(run(0.15)).toBeGreaterThan(run(0.85));
  });
});
