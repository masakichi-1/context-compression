import { describe, expect, it } from 'vitest';
import { RandomGenerator } from '../../core/RandomGenerator';
import { CHARACTER_IDS, CHARACTERS, MAX_CHARACTERS, characterEffect, characterNames, charactersOf, raceDayMotivation, randomCharacters, shapeByCharacter } from '../../horse/HorseCharacter';
import { generateHorse } from '../../career/CareerWorld';
import { toHorseData, type WorldHorse } from '../../world/Horses';
import { parseHorse } from '../../data/Validation';
import { runRidden, scriptedRider } from '../../simulation/RiddenRun';
import { BALANCED, TOTO, VETERAN } from '../helpers/fixtures';

describe('horse characters (Phase 10-E): one to three per horse', () => {
  it('a horse has one to three different characters, none against another; front-runners are keener than closers', () => {
    const rng = new RandomGenerator('chars');
    const draw = (style: 'front' | 'closer') => Array.from({ length: 3000 }, () => randomCharacters(rng, style));
    const front = draw('front');
    const closer = draw('closer');
    const sizes = new Set(front.map((c) => c.length));
    expect(sizes).toEqual(new Set([1, 2, 3]));
    for (const c of [...front, ...closer]) {
      expect(c.length).toBeLessThanOrEqual(MAX_CHARACTERS);
      expect(new Set(c).size).toBe(c.length);
      expect(c.includes('calm') && c.includes('keen')).toBe(false);
      expect(c.includes('lazy') && c.includes('sharp')).toBe(false);
    }
    const count = (all: string[][], id: string) => all.filter((c) => c.includes(id)).length;
    for (const id of CHARACTER_IDS) expect(count(front, id)).toBeGreaterThan(0);
    expect(count(front, 'keen')).toBeGreaterThan(count(closer, 'keen') * 2);
    expect(count(closer, 'lazy')).toBeGreaterThan(count(front, 'lazy') * 2);
  });

  it('characters shape 気性 / 操縦性 / quirks in their own direction and add up (a little less than in full), within 0..100', () => {
    const base = generateHorse(new RandomGenerator('b'), 1, 'open', 3, [{ id: 'o' } as never], [{ id: 't' } as never], new Set()).data;
    const keen = shapeByCharacter(base.abilities, base.quirks, ['keen']);
    const calm = shapeByCharacter(base.abilities, base.quirks, ['calm']);
    expect(keen.abilities.temperament).toBeGreaterThan(calm.abilities.temperament);
    expect(keen.abilities.handling).toBeLessThan(calm.abilities.handling);
    const both = characterEffect(['keen', 'game']);
    expect(both.guts).toBeGreaterThan(characterEffect(['keen']).guts);
    expect(both.guts).toBeLessThan(CHARACTERS.keen.guts + CHARACTERS.game.guts);
    for (const ids of [['keen', 'stubborn', 'timid'], ['lazy', 'game'], ...CHARACTER_IDS.map((i) => [i])] as const) {
      const s = shapeByCharacter(base.abilities, base.quirks, ids);
      for (const v of [s.abilities.temperament, s.abilities.handling, s.abilities.guts, s.quirks.idling, s.quirks.whipResponse]) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(100);
      }
    }
    expect(characterNames(['keen', 'game'])).toBe('気性が激しい・勝負根性');
  });

  it('generated career horses and world horses carry characters; the same horse always has the same ones', () => {
    const a = generateHorse(new RandomGenerator('x'), 5, 'open', 3, [{ id: 'o' } as never], [{ id: 't' } as never], new Set()).data;
    expect(a.characters?.length).toBeGreaterThanOrEqual(1);
    expect(charactersOf(a)).toEqual(a.characters);
    const noChar = { id: 'old-1', aptitudes: a.aptitudes } as never;
    expect(charactersOf(noChar)).toEqual(charactersOf(noChar));
    const w = { id: 'h1', name: 'テスト', sex: 'colt', birthYear: 2020, coat: 'bay', rating: 60, growth: 'normal', turf: 70, dirt: 50, jump: 40, bestDistance: 1600, distanceRange: 400, style: 'stalker' } as unknown as WorldHorse;
    expect(toHorseData(w, '2024-06-01').characters).toEqual(toHorseData(w, '2024-06-01').characters);
    expect(parseHorse({ ...a }).characters).toEqual(a.characters);
  });

  it('willingness on the day varies by characters and stays in 0..1', () => {
    const rng = new RandomGenerator('m');
    const mean = (ids: ('keen' | 'lazy' | 'game')[]) => Array.from({ length: 500 }, () => raceDayMotivation(ids, rng)).reduce((x, y) => x + y, 0) / 500;
    expect(mean(['keen'])).toBeGreaterThan(mean(['lazy']));
    expect(mean(['keen', 'game'])).toBeGreaterThan(mean(['keen']));
    for (const id of CHARACTER_IDS) {
      const v = raceDayMotivation([id], rng);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
  });

  it('the willingness of the day is felt in the race: a flat day runs slower than a keen one (same horse, same ride)', () => {
    const run = (motivation: number) => {
      // the mean over a few rides (the effect is small next to the choice of when to kick)
      const ts = [300, 400, 500].flatMap((kickAt) =>
        [0.2, 0.4].map((restrain) => runRidden({ horse: BALANCED, course: TOTO, distance: 2000, going: 'firm', jockey: VETERAN, script: scriptedRider({ restrain, kickAt, strokePhaseError: 0 }), sampleEvery: 30, day: { condition: 0.5, motivation } }).finishTime),
      );
      return ts.reduce((x, y) => x + y, 0) / ts.length;
    };
    expect(run(0.15)).toBeGreaterThan(run(0.85));
  });
});
