import { describe, expect, it } from 'vitest';
import fieldRaw from '../../../public/data/horses/sample-field.json';
import { GameEngine } from '../../core/GameEngine';
import { parseHorse } from '../../data/Validation';
import { NEUTRAL_RIDER_INPUT } from '../../core/Types';
import { RaceManager } from '../../racing/RaceManager';
import { jumpLoopPositions } from '../../racing/Jumps';
import { AI_JOCKEYS, TOTO } from '../helpers/fixtures';
import { builtVenue } from '../helpers/jra';

const field = (fieldRaw as unknown[]).map(parseHorse);
const kokura = () => builtVenue('kokura').find((b) => b.data.id.includes('turf'))!.data;

describe('障害 (steeplechase)', () => {
  it('obstacles stand on the straights only, spaced out, and none close before the post', () => {
    const rc = kokura();
    const race = new RaceManager({ course: { ...rc, jump: true }, distance: 2860, going: 'firm', seed: 'j0', entries: field.slice(0, 14).map((horse, i) => ({ horse, jockey: AI_JOCKEYS[i]! })) });
    const pos = race.course.jumpS;
    expect(pos.length).toBeGreaterThanOrEqual(4);
    for (let i = 1; i < pos.length; i++) expect(pos[i]! - pos[i - 1]!).toBeGreaterThanOrEqual(120);
    for (const s of pos) {
      expect([-15, 0, 15].every((d) => race.course.geometry.sample(s + d).railRadius === null)).toBe(true);
      const toFinish = (rc.finishLine - s + race.course.geometry.length) % race.course.geometry.length;
      expect(toFinish).toBeGreaterThanOrEqual(130);
    }
    // the race meets them each lap: more than a lap means more obstacles
    expect(race.jumpAt.length).toBeGreaterThan(pos.length);
    expect(race.jumpAt.every((p) => p > 150 && p < 2860 - 130)).toBe(true);
  });

  it('a flat race has no obstacles; a jump race is lifted over them, loses time to them and still finishes', () => {
    const entries = field.slice(0, 14).map((horse, i) => ({ horse, jockey: AI_JOCKEYS[i]! }));
    const flat = new RaceManager({ course: kokura(), distance: 2860, going: 'firm', seed: 'j1', entries });
    expect(flat.jumpAt).toHaveLength(0);
    const rc = { ...kokura(), jump: true };
    const jump = new RaceManager({ course: rc, distance: 2860, going: 'firm', seed: 'j1', entries });
    const engine = new GameEngine();
    engine.addSystem(jump);
    let maxH = 0;
    let g = 0;
    while (!jump.isFinished && g++ < 800) {
      engine.runTicks(30);
      for (const s of jump.states) maxH = Math.max(maxH, s.jumpH ?? 0);
    }
    expect(jump.isFinished).toBe(true);
    expect(maxH).toBeGreaterThan(0.5); // horses really left the ground
    const rj = jump.result();
    const rf = RaceManager.run({ course: kokura(), distance: 2860, going: 'firm', seed: 'j1', entries });
    const mean = (r: typeof rj) => {
      const ts = r.runners.filter((x) => !x.fell).map((x) => x.time);
      return ts.reduce((a, b) => a + b, 0) / ts.length;
    };
    expect(mean(rj)).toBeGreaterThan(mean(rf)); // the obstacles cost time
  }, 120_000);

  it('falls over fences are not common: in 30 steeplechases a minority have one', () => {
    let withFall = 0;
    const N = 30;
    const rc = { ...kokura(), jump: true };
    for (let k = 0; k < N; k++) {
      const r = RaceManager.run({ course: rc, distance: 2860, going: 'firm', seed: `jf${k}`, entries: field.slice(0, 14).map((horse, i) => ({ horse, jockey: AI_JOCKEYS[(i + k) % 18]! })) });
      if (r.accidents.length > 0) withFall++;
    }
    expect(withFall).toBeLessThanOrEqual(N * 0.35);
    void TOTO;
    void jumpLoopPositions;
  }, 280_000);

  it('踏み切り: a well-timed take-off request loses less speed at the fence than leaving it to the horse', () => {
    const rc = { ...kokura(), jump: true };
    const loss = (good: boolean, seed: string) => {
      const entries = field.slice(0, 14).map((horse, i) => ({ horse, jockey: AI_JOCKEYS[i]! })) as unknown as ConstructorParameters<typeof RaceManager>[0]['entries'];
      let m: RaceManager | null = null;
      (entries[0] as { rider?: unknown }).rider = () => {
        const cue = good && m ? m.jumpCue(0) : null;
        return { ...NEUTRAL_RIDER_INPUT, jump: cue !== null && cue <= 8 && cue >= 3 };
      };
      m = new RaceManager({ course: rc, distance: 2860, going: 'firm', seed, entries });
      const e = new GameEngine();
      e.addSystem(m);
      const losses: number[] = [];
      let before = 0;
      for (let g = 0; g < 60 * 200 && !m.isFinished && losses.length < 4; g++) {
        const was = m.runners[0]!.jumpT;
        before = m.states[0]!.speed;
        e.runTicks(1);
        if (was === null && m.runners[0]!.jumpT !== null) losses.push(1 - m.states[0]!.speed / before);
      }
      return losses.reduce((a, b) => a + b, 0) / Math.max(1, losses.length);
    };
    const good = ['t1', 't2'].map((sd) => loss(true, sd));
    const none = ['t1', 't2'].map((sd) => loss(false, sd));
    expect(Math.max(...good)).toBeLessThan(Math.min(...none));
  }, 280_000);

  it('踏み切り: asking far too early, or not in time, brings the horse down; a good request does not', () => {
    const rc = { ...kokura(), jump: true };
    const falls = (mode: 'good' | 'early' | 'none', n: number) => {
      let c = 0;
      for (let k = 0; k < n; k++) {
        const entries = field.slice(0, 14).map((horse, i) => ({ horse, jockey: AI_JOCKEYS[i]! })) as unknown as ConstructorParameters<typeof RaceManager>[0]['entries'];
        let m: RaceManager | null = null;
        (entries[0] as { rider?: unknown }).rider = () => {
          const cue = m ? m.jumpCue(0) : null;
          const on = cue !== null && (mode === 'good' ? cue <= 8 && cue >= 3 : mode === 'early' ? cue > 30 && cue < 40 : false);
          return { ...NEUTRAL_RIDER_INPUT, jump: on };
        };
        m = new RaceManager({ course: rc, distance: 2860, going: 'firm', seed: `mf${k}`, entries });
        const e = new GameEngine();
        e.addSystem(m);
        for (let g = 0; g < 60 * 200 && !m.isFinished && !m.hasFallen(0) && (m.runners[0]!.nextJump < 1 || m.runners[0]!.jumpT !== null); g++) e.runTicks(1);
        if (m.hasFallen(0)) c++;
      }
      return c;
    };
    expect(falls('early', 3)).toBe(3);
    expect(falls('none', 8)).toBeGreaterThan(0);
    expect(falls('good', 3)).toBe(0);
  }, 280_000);
});
