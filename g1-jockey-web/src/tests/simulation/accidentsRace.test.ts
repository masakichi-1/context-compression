import { describe, expect, it } from 'vitest';
import fieldRaw from '../../../public/data/horses/sample-field.json';
import { GameEngine } from '../../core/GameEngine';
import { parseHorse } from '../../data/Validation';
import { RaceManager } from '../../racing/RaceManager';
import { AI_JOCKEYS, TOTO } from '../helpers/fixtures';

const field = (fieldRaw as unknown[]).map(parseHorse);

describe('落馬 in a full race (Phase 10-G)', () => {
  it('falls are rare, the fallen horse is out (no time, placed after those who finished), and the places stay 1..n', () => {
    let withFall = 0;
    const N = 60;
    for (let k = 0; k < N; k++) {
      const race = new RaceManager({ course: TOTO, distance: [1200, 1600, 2000][k % 3]!, going: 'firm', seed: `acc${k}`, entries: field.slice(0, 18).map((horse, i) => ({ horse, jockey: AI_JOCKEYS[(i + k) % 18]! })) });
      const engine = new GameEngine();
      engine.addSystem(race);
      let g = 0;
      while (!race.isFinished && g++ < 600) engine.runTicks(60);
      expect(race.isFinished).toBe(true);
      const r = race.result();
      const places = r.runners.map((x) => x.place).sort((a, b) => a - b);
      expect(places).toEqual(places.map((_, i) => i + 1));
      if (r.accidents.length > 0) {
        withFall++;
        const fell = r.runners.filter((x) => x.fell);
        expect(fell.length).toBe(r.accidents.length);
        const finishers = r.runners.filter((x) => !x.fell);
        for (const f of fell) {
          expect(Number.isNaN(f.time)).toBe(true);
          expect(f.margin).toBe('競走中止');
          for (const x of finishers) expect(f.place).toBeGreaterThan(x.place);
        }
      }
    }
    expect(withFall).toBeLessThanOrEqual(N * 0.12); // about one race in forty: never a common thing
  }, 300_000);
});
