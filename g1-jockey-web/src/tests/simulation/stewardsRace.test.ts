import { describe, expect, it } from 'vitest';
import fieldRaw from '../../../public/data/horses/sample-field.json';
import { parseHorse } from '../../data/Validation';
import { RaceManager } from '../../racing/RaceManager';
import { AI_JOCKEYS, TOTO } from '../helpers/fixtures';

const field = (fieldRaw as unknown[]).map(parseHorse);

describe('降着 in a full race (Phase 10-G)', () => {
  it('the places are always 1..n once, a demoted horse sits just behind the one it hampered, and inquiries are the exception', () => {
    let inquiries = 0;
    const N = 9;
    for (let k = 0; k < N; k++) {
      const r = RaceManager.run({ course: TOTO, distance: [1200, 1600, 2000][k % 3]!, going: 'firm', seed: `stew${k}`, entries: field.slice(0, 18).map((horse, i) => ({ horse, jockey: AI_JOCKEYS[i]! })) });
      const places = r.runners.map((x) => x.place).sort((a, b) => a - b);
      expect(places).toEqual(places.map((_, i) => i + 1));
      if (r.inquired.length > 0) inquiries++;
      for (const d of r.stewards) {
        const o = r.runners.find((x) => x.index === d.offender)!;
        const v = r.runners.find((x) => x.index === d.victim)!;
        expect(o.place).toBe(v.place + 1);
        expect(o.place).toBe(d.to);
        expect(o.margin).toBe('降着');
        expect(d.to).toBeGreaterThan(d.from);
      }
    }
    expect(inquiries).toBeLessThanOrEqual(N / 2);
  });
});
