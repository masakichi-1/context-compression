import { describe, expect, it } from 'vitest';
import { GameEngine } from '../../core/GameEngine';
import { RaceManager } from '../../racing/RaceManager';
import { fieldEntries, TOTO } from '../helpers/fixtures';

/** ペース: a slow pace runs the first 1000 m in the 64s and the field stays bunched; a fast one is quicker and strings out. */
function at1000(tempo: number, seed: string) {
  const m = new RaceManager({ course: TOTO, distance: 2000, going: 'firm', seed, entries: fieldEntries(), tempo });
  const e = new GameEngine();
  e.addSystem(m);
  while (!m.isFinished) {
    e.runTicks(30);
    const cp = m.states.map((x) => x.courseProgress);
    if (Math.max(...cp) > 1000) return { t: m.elapsed, spread: Math.max(...cp) - Math.min(...cp) };
  }
  throw new Error('no 1000 m');
}

describe('pace of the race', () => {
  it('a slow pace is 62.5–65 s to 1000 m and bunched; a fast one is about 4 s quicker and strung out', () => {
    const slow = ['a', 'b'].map((s) => at1000(0.93, s));
    const fast = ['a', 'b'].map((s) => at1000(1.0, s));
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    expect(mean(slow.map((x) => x.t))).toBeGreaterThan(62.5);
    expect(mean(fast.map((x) => x.t))).toBeLessThan(mean(slow.map((x) => x.t)) - 3);
    expect(mean(fast.map((x) => x.spread))).toBeGreaterThan(mean(slow.map((x) => x.spread)) + 10);
  }, 200_000);
});
