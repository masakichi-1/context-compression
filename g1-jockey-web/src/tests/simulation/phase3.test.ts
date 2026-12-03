/**
 * Phase 3 acceptance (spec §17 Phase 3):
 *  - 18頭が自律走行する
 *  - 馬群が自然に形成される
 *  - 進路が塞がる状況がある
 *  - 複数の展開が成立する
 * plus spec §16-3 checks (no overlap, no stall, valid order, determinism).
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_RACE_CONFIG as RC } from '../../config/RaceConfig';
import { GameEngine } from '../../core/GameEngine';
import { RaceManager, riderFromScript, type RaceSetup } from '../../racing/RaceManager';
import type { RaceResult } from '../../racing/RaceResult';
import { scriptedRider } from '../../simulation/RiddenRun';
import { FIELD, TOTO, VETERAN, fieldEntries } from '../helpers/fixtures';

const setup = (seed: string, over: Partial<RaceSetup> = {}): RaceSetup => ({
  course: TOTO, distance: 2000, going: 'firm', seed, entries: fieldEntries(), ...over,
});

// Run a handful of races once and share them between tests.
const SEEDS = ['p3-a', 'p3-b', 'p3-c', 'p3-d', 'p3-e', 'p3-f'];
const results: RaceResult[] = SEEDS.map((s, k) => {
  const entries = fieldEntries();
  const rot = [...entries.slice(k * 3), ...entries.slice(0, k * 3)]; // vary the draw
  return RaceManager.run(setup(s, { entries: rot }));
});

describe('Phase 3: 18 horses race autonomously', () => {
  it('every horse finishes, in a plausible time, with a consistent order', () => {
    for (const r of results) {
      expect(r.finished).toBe(true);
      expect(r.runners).toHaveLength(18);
      // a horse that came down (落馬) has no time
      for (const x of r.runners.filter((y) => !y.fell)) {
        expect(Number.isFinite(x.time)).toBe(true);
        expect(2000 / x.time).toBeGreaterThan(14.5);
        expect(2000 / x.time).toBeLessThan(18);
      }
      // the places are 1..n in order; the times rise with the places, except for a horse the stewards moved down (降着・失格)
      const moved = new Set(r.stewards.map((d) => d.offender));
      const rest = r.runners.filter((x) => !moved.has(x.index) && !x.fell);
      for (let i = 1; i < rest.length; i++) expect(rest[i]!.time).toBeGreaterThanOrEqual(rest[i - 1]!.time);
      r.runners.forEach((x, i) => {
        expect(x.place).toBe(i + 1);
        if (i > 0) expect(x.margin).not.toBe('');
      });
    }
  });

  it('a field spreads over seconds, not minutes', () => {
    for (const r of results) {
      const done = r.runners.filter((y) => !y.fell);
      const spread = done.at(-1)!.time - done[0]!.time;
      expect(spread).toBeGreaterThan(1);
      expect(spread).toBeLessThan(15);
    }
  });
});

describe('Phase 3: pack, blocking and contact', () => {
  it('a pack forms: horses come in off their gates and run close together', () => {
    for (const r of results) {
      const lanes = r.runners.map((x) => x.meanLane).sort((a, b) => a - b);
      expect(lanes[Math.floor(lanes.length / 2)]!).toBeLessThan(6); // median horse near the rail
      const behind = r.runners.map((x) => x.behindAtHalf).sort((a, b) => a - b);
      // the middle of the field is within ~40 lengths of the leader at half way
      expect(behind[Math.floor(behind.length / 2)]!).toBeLessThan(100);
    }
  });

  it('horses get blocked and have contact in races', () => {
    const blocked = results.reduce((a, r) => a + r.runners.reduce((b, x) => b + x.blockedSeconds, 0), 0);
    expect(blocked).toBeGreaterThan(5);
    expect(results.every((r) => r.totalContacts > 0)).toBe(true);
    expect(results.some((r) => r.runners.some((x) => x.overtakes > 0))).toBe(true);
  });

  it('never leaves horses overlapping, off the course, or stalled (tick-by-tick)', () => {
    const race = new RaceManager(setup('p3-ticks'));
    const engine = new GameEngine();
    engine.addSystem(race);
    let maxPen = 0;
    let minSpeedAfterStart = Infinity;
    while (!race.isFinished && engine.tick < 60 * 200) {
      engine.runTicks(1);
      const s = race.states;
      const active = race.runners.map((r) => !r.finished);
      for (let i = 0; i < s.length; i++) {
        if (!active[i]) continue;
        const a = s[i]!;
        expect(a.lane).toBeGreaterThanOrEqual(0.6 - 1e-9);
        expect(a.lane).toBeLessThanOrEqual(TOTO.width - 0.6 + 1e-9);
        if (race.elapsed > 8) minSpeedAfterStart = Math.min(minSpeedAfterStart, a.speed);
        for (let j = i + 1; j < s.length; j++) {
          if (!active[j]) continue;
          const b = s[j]!;
          const ds = Math.abs(b.courseProgress - a.courseProgress);
          const dd = Math.abs(b.lane - a.lane);
          if (ds < RC.bodyLength - 1e-6 && dd < RC.bodyWidth - 1e-6) maxPen = Math.max(maxPen, Math.min(RC.bodyLength - ds, RC.bodyWidth - dd));
        }
      }
    }
    expect(race.isFinished).toBe(true);
    expect(maxPen).toBeLessThan(0.05);
    expect(minSpeedAfterStart).toBeGreaterThan(9);
  }, 30_000);
});

describe('Phase 3: different races unfold differently', () => {
  it('several different winners, paces and winning styles across seeds', () => {
    const winners = new Set(results.map((r) => r.runners[0]!.horseId));
    const styles = new Set(results.flatMap((r) => r.runners.slice(0, 3).map((x) => x.runningStyle)));
    const paces = results.map((r) => r.first1000);
    expect(winners.size).toBeGreaterThanOrEqual(3);
    expect(styles.size).toBeGreaterThanOrEqual(3);
    expect(Math.max(...paces) - Math.min(...paces)).toBeGreaterThan(0.3);
  });

  it('is deterministic for a seed', () => {
    const a = RaceManager.run(setup('p3-det'));
    const b = RaceManager.run(setup('p3-det'));
    expect(a).toEqual(b);
  }, 30_000);
});

describe('Phase 3: the rider decides the result (spec §0)', () => {
  it('the same horse in the same field finishes better with a good ride than a bad one', () => {
    const idx = FIELD.findIndex((h) => h.abilities.temperament >= 60);
    expect(idx).toBeGreaterThanOrEqual(0);
    const place = (script: Parameters<typeof riderFromScript>[0], seed: string) => {
      const entries = fieldEntries();
      entries[idx] = { horse: FIELD[idx]!, jockey: VETERAN, rider: riderFromScript(script) } as never;
      const r = RaceManager.run(setup(seed, { entries }));
      return r.runners.find((x) => x.index === idx)!.place;
    };
    const seeds = ['ride-1', 'ride-2', 'ride-3'];
    const good = seeds.map((s) => place(scriptedRider({ restrain: 0.35, kickAt: 450, strokePhaseError: 0, whipEvery: 2, whipWithin: 250 }), s));
    const bad = seeds.map((s) => place(scriptedRider({ restrain: 0, kickAt: 1500, strokePhaseError: 0.5 }), s));
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    expect(mean(bad) - mean(good)).toBeGreaterThan(3);
  }, 30_000);
});
