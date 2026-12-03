/**
 * Phase 9-7: the venues act on the race, not only on the picture. The official profiles' hills
 * slow it (中山), the grass and the going do what they do at JRA tracks (洋芝, wet sand dirt),
 * and the length of the home straight changes how races are won (東京 vs 福島).
 */
import { describe, expect, it } from 'vitest';
import type { Going } from '../../core/Types';
import type { CourseData } from '../../racing/RaceCourse';
import { RaceManager } from '../../racing/RaceManager';
import { fieldEntries } from '../helpers/fixtures';
import { builtVenue } from '../helpers/jra';

const course = (venue: string, id: string) => builtVenue(venue).find((b) => b.data.id === id)!.data;
const winner = (c: CourseData, d: number, seed: string, going: Going = 'firm') => {
  const r = RaceManager.run({ course: c, distance: d, going, seed, entries: fieldEntries() });
  return r.runners.find((x) => x.place === 1)!;
};
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;

describe('venues in the physics (Phase 9-7)', () => {
  it('中山: the official profile (5.3 m, a 2.2 m hill before the post) costs about 2 s over 2000 m and slows the finish', () => {
    const nk = course('nakayama', 'nakayama-turf-inner-A');
    const flat = { ...nk, elevation: [{ s: 0, h: 0 }] };
    const real = [0, 1, 2, 3].map((k) => winner(nk, 2000, `s${k}`));
    const level = [0, 1, 2, 3].map((k) => winner(flat, 2000, `s${k}`));
    const dt = mean(real.map((x) => x.time)) - mean(level.map((x) => x.time));
    expect(dt).toBeGreaterThan(1);
    expect(dt).toBeLessThan(3.5);
    expect(mean(real.map((x) => x.last600))).toBeGreaterThan(mean(level.map((x) => x.last600)) + 0.4);
  }, 120_000);

  it('札幌: 洋芝 runs slower than 野芝 would on the same course', () => {
    const sp = course('sapporo', 'sapporo-turf-A');
    expect(sp.grass).toBe('yoshiba');
    const yo = mean([0, 1, 2].map((k) => winner(sp, 2000, `s${k}`).time));
    const no = mean([0, 1, 2].map((k) => winner({ ...sp, grass: 'noshiba' }, 2000, `s${k}`).time));
    expect(yo - no).toBeGreaterThan(0.3);
    expect(yo - no).toBeLessThan(2.5);
  }, 120_000);

  it('東京 ダート: a wet (不良) track runs faster than a dry (良) one', () => {
    const td = course('tokyo', 'tokyo-dirt');
    const firm = mean([0, 1, 2].map((k) => winner(td, 1600, `s${k}`, 'firm').time));
    const soft = mean([0, 1, 2].map((k) => winner(td, 1600, `s${k}`, 'soft').time));
    expect(soft).toBeLessThan(firm - 0.3);
  }, 120_000);

  it('東京 (525.9 m straight) is won from further back than 福島 (292 m) over the same 1800 m', () => {
    const tk = course('tokyo', 'tokyo-turf-A');
    const fk = course('fukushima', 'fukushima-turf-A');
    const N = 16;
    const t = Array.from({ length: N }, (_, k) => winner(tk, 1800, `c${k}`).placeAt[2]!);
    const f = Array.from({ length: N }, (_, k) => winner(fk, 1800, `c${k}`).placeAt[2]!);
    expect(mean(t)).toBeGreaterThan(mean(f) + 0.5);
  }, 240_000);
});
