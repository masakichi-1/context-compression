/**
 * Game balance checks (spec §16-4). Kept small enough for every CI run;
 * scripts/raceBalance.ts and scripts/styleValue.ts run the 100+ race versions.
 *
 * Covered elsewhere:
 *  - 追い操作・ムチの連打が最適解でない → phase2.test.ts (ムチ, リズム)
 *  - 折り合いに価値がある → phase2.test.ts (折り合い)
 *  - 仕掛けの判断が重要 → phase1.test.ts, phase2.test.ts
 */
import { describe, expect, it } from 'vitest';
import type { HorseData } from '../../horse/HorseEntity';
import type { RunningStyle } from '../../horse/HorseAttributes';
import { RaceManager } from '../../racing/RaceManager';
import type { RaceResult } from '../../racing/RaceResult';
import { AI_JOCKEYS, FIELD, TOTO } from '../helpers/fixtures';

const run = (horses: HorseData[], seed: string, distance = 2000): RaceResult =>
  RaceManager.run({ course: TOTO, distance, going: 'firm', seed, entries: horses.map((horse, i) => ({ horse, jockey: AI_JOCKEYS[i]! })) });

describe('§16-4 game balance', () => {
  it('no running style is overpowered: the same horses ridden as each style finish within a few places', () => {
    const styles: RunningStyle[] = ['front', 'stalker', 'midpack', 'closer'];
    const subjects = [6, 10];
    const mean: Record<string, number> = {};
    for (const st of styles) {
      let sum = 0;
      let n = 0;
      for (const idx of subjects) {
        for (const k of [0, 1, 2]) {
          const horses = FIELD.map((h, i) => (i === idx ? { ...h, aptitudes: { ...h.aptitudes, runningStyle: st } } : h));
          sum += run(horses, `bal-${idx}-${k}`).runners.find((x) => x.index === idx)!.place;
          n++;
        }
      }
      mean[st] = sum / n;
    }
    const vals = Object.values(mean);
    expect(Math.max(...vals) - Math.min(...vals)).toBeLessThan(4);
  }, 120_000);

  const races = ['mix-a', 'mix-b', 'mix-c', 'mix-d', 'mix-e', 'mix-f'].map((s, k) => {
    const rot = [...FIELD.slice(k * 3), ...FIELD.slice(0, k * 3)];
    return { result: run(rot, s), horses: rot };
  });

  it('no single ability decides races: the fastest horse does not simply win', () => {
    let fastestWins = 0;
    for (const { result, horses } of races) {
      const fastest = horses.reduce((b, h, i) => (h.abilities.speed > horses[b]!.abilities.speed ? i : b), 0);
      if (result.runners[0]!.index === fastest) fastestWins++;
    }
    expect(fastestWins).toBeLessThan(races.length);
    // and a one-dimensional horse (all speed, no stamina) is beaten at 2400 m
    const oneTrick: HorseData = { ...FIELD[9]!, id: 'one-trick', abilities: { ...FIELD[9]!.abilities, speed: 100, endurance: 15, fatigueResistance: 20 } };
    const horses = FIELD.map((h, i) => (i === 9 ? oneTrick : h));
    const places = ['ot-1', 'ot-2', 'ot-3'].map((s) => run(horses, s, 2400).runners.find((x) => x.index === 9)!.place);
    expect(Math.min(...places)).toBeGreaterThan(1);
  }, 120_000);

  it('both the inside and the outside can win: placed horses come from different lanes', () => {
    const lanes = races.flatMap(({ result }) => result.runners.slice(0, 3).map((x) => x.meanLane));
    expect(Math.min(...lanes)).toBeLessThan(2.5);
    expect(Math.max(...lanes)).toBeGreaterThan(3.5);
  });

  it('several horses and styles share the wins', () => {
    const winners = new Set(races.map(({ result }) => result.runners[0]!.horseId));
    const placedStyles = new Set(races.flatMap(({ result }) => result.runners.slice(0, 3).map((x) => x.runningStyle)));
    expect(winners.size).toBeGreaterThanOrEqual(3);
    expect(placedStyles.size).toBeGreaterThanOrEqual(3);
  });
});
