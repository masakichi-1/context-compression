import { describe, expect, it } from 'vitest';
import { isPhotoFinish, photoFrame } from '../../racing/PhotoFinish';
import { RaceManager } from '../../racing/RaceManager';
import type { RunnerResult } from '../../racing/RaceResult';
import { AI_JOCKEYS, FIELD, TOTO } from '../helpers/fixtures';

const r = (place: number, marginLengths: number, over: Partial<RunnerResult> = {}) =>
  ({ place, gate: place + 2, horseName: `h${place}`, time: 100 + place, marginLengths, meanLane: place, external: false, ...over }) as RunnerResult;

describe('写真判定 (Phase 10-E)', () => {
  it('a margin under アタマ差 between the first three is a photo finish; clear margins are not', () => {
    expect(isPhotoFinish([r(1, 0), r(2, 0.05), r(3, 3)])).toBe(true);
    expect(isPhotoFinish([r(1, 0), r(2, 2), r(3, 0.1)])).toBe(true);
    expect(isPhotoFinish([r(1, 0), r(2, 0.5), r(3, 0.4)])).toBe(false);
    // a close finish behind the first three is not looked at
    expect(isPhotoFinish([r(1, 0), r(2, 1), r(3, 1), r(4, 0.01)])).toBe(false);
    expect(isPhotoFinish([r(1, 0), r(2, 0.05, { time: NaN })])).toBe(false);
  });

  it('the photo shows the horses within 6 m with where their noses are', () => {
    const f = photoFrame([r(1, 0), r(2, 0.05), r(3, 0.5), r(4, 4), r(5, 1)]);
    expect(f.label).toBe('ハナ');
    expect(f.entries.map((e) => e.place)).toEqual([1, 2, 3]);
    expect(f.entries[0]!.behind).toBe(0);
    expect(f.entries[1]!.behind).toBeCloseTo(0.12, 5);
    expect(f.entries[2]!.behind).toBeCloseTo(1.32, 5);
  });

  it('real races carry their margins in lengths, in order', () => {
    const res = RaceManager.run({ course: TOTO, distance: 1600, going: 'firm', seed: 'photo', entries: FIELD.map((horse, i) => ({ horse, jockey: AI_JOCKEYS[i]! })) });
    expect(res.runners[0]!.marginLengths).toBe(0);
    for (const x of res.runners.slice(1)) expect(x.marginLengths).toBeGreaterThanOrEqual(0);
    const behind = res.runners.reduce((a, x) => a + x.marginLengths, 0);
    expect(behind).toBeGreaterThan(0);
    expect(typeof isPhotoFinish(res.runners)).toBe('boolean');
  }, 60_000);
});
