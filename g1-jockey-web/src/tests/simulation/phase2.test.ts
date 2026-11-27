/**
 * Phase 2 acceptance (spec §17 Phase 2):
 * 同一馬、同一条件で騎乗方法を変えた場合に、走行結果に意味のある差が発生する。
 */
import { describe, expect, it } from 'vitest';
import type { Going } from '../../core/Types';
import type { HorseData } from '../../horse/HorseEntity';
import type { JockeyData } from '../../jockey/JockeyEntity';
import { runRidden, scriptedRider, type ScriptOptions } from '../../simulation/RiddenRun';
import { BALANCED, NISHI, ROOKIE, SPRINTER, TOTO, VETERAN, variant } from '../helpers/fixtures';

const ride = (horse: HorseData, o: ScriptOptions, jockey: JockeyData = VETERAN, extra: Partial<Parameters<typeof runRidden>[0]> = {}) =>
  runRidden({ horse, course: TOTO, distance: 2000, going: 'firm' as Going, jockey, script: scriptedRider(o), sampleEvery: 30, ...extra });

const HOT = variant('hot', { temperament: 90 });
const CALM = variant('calm', { temperament: 15 });

describe('Phase 2: 折り合い', () => {
  it('a hot horse must be settled: gentle restraint beats a loose rein by seconds', () => {
    const loose = ride(HOT, { restrain: 0, kickAt: 400, strokePhaseError: 0 });
    const settled = ride(HOT, { restrain: 0.35, kickAt: 400, strokePhaseError: 0 });
    expect(loose.finishTime - settled.finishTime).toBeGreaterThan(3);
    expect(settled.meanKakari).toBeLessThan(loose.meanKakari - 0.1);
    // 掛かり is not a slowdown: the keen horse is AHEAD early and pays for it late.
    expect(loose.splits[3]!.time).toBeLessThan(settled.splits[3]!.time);
    const last400 = (r: typeof loose) => r.finishTime - r.splits.find((s) => s.distance === 1600)!.time;
    expect(last400(loose)).toBeGreaterThan(last400(settled) + 2);
  });

  it('a calm horse does not need it: holding it back only costs time', () => {
    const loose = ride(CALM, { restrain: 0, kickAt: 400, strokePhaseError: 0 });
    const held = ride(CALM, { restrain: 0.5, kickAt: 400, strokePhaseError: 0 });
    expect(held.finishTime).toBeGreaterThan(loose.finishTime + 3);
  });

  it('jerky hands wind a hot horse up compared with steady contact at the same mean tension', () => {
    const steady = ride(HOT, { restrain: 0.4, kickAt: 400, strokePhaseError: 0 });
    const jerky = ride(HOT, { restrain: 0.4, jerkAmplitude: 0.3, kickAt: 400, strokePhaseError: 0 });
    expect(jerky.meanKakari).toBeGreaterThan(steady.meanKakari + 0.2);
    expect(jerky.finishTime).toBeGreaterThan(steady.finishTime + 2);
  });

  it('a skilled jockey settles the same hot horse better with the same hands', () => {
    const o = { restrain: 0.35, kickAt: 400, strokePhaseError: 0 };
    const vet = ride(HOT, o, VETERAN);
    const rookie = ride(HOT, o, ROOKIE);
    expect(vet.meanKakari).toBeLessThan(rookie.meanKakari);
    expect(vet.finishTime).toBeLessThan(rookie.finishTime);
  });
});

describe('Phase 2: 仕掛け and リズム', () => {
  it('kick timing still matters with a rider aboard', () => {
    const times = [200, 400, 800, 1400].map((k) => ride(BALANCED, { restrain: 0.2, kickAt: k, strokePhaseError: 0 }).finishTime);
    const best = Math.min(...times);
    expect(times[3]! - best).toBeGreaterThan(0.5); // too early
    expect(new Set(times.map((t) => t.toFixed(1))).size).toBeGreaterThan(2);
  });

  it('pushing in rhythm with the stride is faster than pushing against it', () => {
    const onBeat = ride(BALANCED, { restrain: 0.3, kickAt: 600, strokePhaseError: 0 });
    const offBeat = ride(BALANCED, { restrain: 0.3, kickAt: 600, strokePhaseError: 0.5 });
    const auto = ride(BALANCED, { restrain: 0.3, kickAt: 600, strokePhaseError: null });
    expect(offBeat.finishTime - onBeat.finishTime).toBeGreaterThan(0.5);
    expect(auto.finishTime).toBeGreaterThan(onBeat.finishTime);
    expect(auto.finishTime).toBeLessThan(offBeat.finishTime);
  });
});

describe('Phase 2: ムチ', () => {
  it('a few well-timed strikes help a tiring horse; spamming is clearly worse than not whipping', () => {
    const base = { restrain: 0.25, kickAt: 400, strokePhaseError: 0 };
    const none = ride(SPRINTER, base);
    const timed = ride(SPRINTER, { ...base, whipEvery: 1.5, whipWithin: 300 });
    const spam = ride(SPRINTER, { ...base, whipEvery: 0.2, whipWithin: 400 });
    expect(timed.finishTime).toBeLessThan(none.finishTime - 0.5);
    expect(spam.finishTime).toBeGreaterThan(none.finishTime + 2);
    expect(spam.maxKakari).toBeGreaterThan(0.9);
  });

  it('whip frequency has an interior optimum (spam is never optimal)', () => {
    const base = { restrain: 0.25, kickAt: 400, strokePhaseError: 0, whipWithin: 300 };
    const times = [3, 1.5, 0.8, 0.4, 0.2].map((w) => ride(BALANCED, { ...base, whipEvery: w }).finishTime);
    const iBest = times.indexOf(Math.min(...times));
    expect(iBest).toBeLessThan(3);
    expect(times[4]!).toBeGreaterThan(Math.min(...times) + 1);
  });
});

describe('Phase 2: モタれ・ソラ', () => {
  it('an uncorrected hanging horse runs wide on a tight course and loses time; correcting it pays', () => {
    const hanger: HorseData = { ...BALANCED, id: 'hanger', lateralBias: 0.9 };
    const opts = { course: NISHI, distance: 1400 };
    const loose = ride(hanger, { restrain: 0.2, kickAt: 400, strokePhaseError: 0 }, VETERAN, opts);
    const fixed = ride(hanger, { restrain: 0.2, kickAt: 400, strokePhaseError: 0, correctHang: 1.6 }, VETERAN, opts);
    expect(loose.finalState.lane).toBeGreaterThan(fixed.finalState.lane + 5);
    expect(loose.distanceTravelled).toBeGreaterThan(fixed.distanceTravelled + 10);
    expect(loose.finishTime).toBeGreaterThan(fixed.finishTime + 0.5);
  });

  it('an idler left clear in front slows; 見せムチ keeps it honest', () => {
    const idler: HorseData = { ...BALANCED, id: 'idler', quirks: { idling: 100, whipResponse: 60 } };
    const clear = () => ({ elapsed: 0, isLeading: true, gapBehind: 12, pacePressure: 0 });
    const ctx = (_s: unknown, t: number) => ({ ...clear(), elapsed: t });
    const base = { restrain: 0.15, kickAt: 400, strokePhaseError: 0 };
    const idle = ride(idler, base, VETERAN, { context: ctx });
    const kept = ride(idler, { ...base, showWhipBelowFocus: 0.7 }, VETERAN, { context: ctx });
    const honest = ride({ ...idler, quirks: { idling: 0, whipResponse: 60 } }, base, VETERAN, { context: ctx });
    expect(idle.finishTime).toBeGreaterThan(honest.finishTime + 1);
    expect(kept.finishTime).toBeLessThan(idle.finishTime - 0.5);
    expect(Math.min(...idle.samples.map((s) => s.focus))).toBeLessThan(0.4);
  });
});

describe('Phase 2: 手応え', () => {
  it('falls through the race, differs from stamina, and is read better by a veteran', () => {
    const vet = ride(HOT, { restrain: 0.35, kickAt: 400, strokePhaseError: 0 }, VETERAN, { seed: 5 });
    const rookie = ride(HOT, { restrain: 0.35, kickAt: 400, strokePhaseError: 0 }, ROOKIE, { seed: 5 });
    const s = vet.samples;
    expect(s.at(-1)!.handFeel).toBeLessThan(s[10]!.handFeel - 0.2);
    const diffs = s.map((x) => Math.abs(x.handFeel - x.stamina));
    expect(Math.max(...diffs)).toBeGreaterThan(0.1);
    expect(vet.meanPerceptionError).toBeLessThan(rookie.meanPerceptionError * 0.5);
  });
});

describe('Phase 2: determinism', () => {
  it('same seed and script → identical race; different seed may change perception only', () => {
    const o = { restrain: 0.3, kickAt: 400, strokePhaseError: 0, whipEvery: 1.5, whipWithin: 300 };
    const a = ride(HOT, o, ROOKIE, { seed: 'x' });
    const b = ride(HOT, o, ROOKIE, { seed: 'x' });
    expect(a.finishTime).toBe(b.finishTime);
    expect(a.finalState).toEqual(b.finalState);
  });
});
