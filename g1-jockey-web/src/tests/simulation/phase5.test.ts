/**
 * Phase 5 (spec §17): スタートからゴールまで1レースを正常に完走できる。
 * plus §14 replay / analysis and the riding evaluation.
 */
import { describe, expect, it } from 'vitest';
import { GameEngine } from '../../core/GameEngine';
import { DataRepository } from '../../data/DataRepository';
import { evaluateRide, potentialTime } from '../../jockey/RidingEvaluation';
import { riderFromScript } from '../../racing/RaceManager';
import type { RaceResult } from '../../racing/RaceResult';
import { InputRecorder, RaceRecorder, buildRace, buildReplay, type RaceSpec } from '../../simulation/RaceReplay';
import { scriptedRider, type ScriptOptions } from '../../simulation/RiddenRun';
import { AI_JOCKEYS, FIELD, SAMPLE_JOCKEYS, TOTO, NISHI } from '../helpers/fixtures';

const repo = DataRepository.fromRecords(FIELD, [TOTO, NISHI], [...SAMPLE_JOCKEYS, ...AI_JOCKEYS]);
const spec = (playerIndex: number, seed = 'p5', distance = 1600): RaceSpec => ({
  courseId: TOTO.id,
  distance,
  going: 'firm',
  seed,
  playerIndex,
  entries: FIELD.map((h, i) => ({ horseId: h.id, jockeyId: i === playerIndex ? 'sample-veteran' : AI_JOCKEYS[i]!.id })),
});

/** Runs a race with a scripted player, recording inputs and telemetry. */
function play(s: RaceSpec, o: ScriptOptions) {
  const rec = new InputRecorder();
  const race = buildRace(s, repo, rec.wrap(riderFromScript(scriptedRider(o))));
  const tel = new RaceRecorder(race);
  const engine = new GameEngine();
  engine.addSystem(race);
  engine.addSystem(tel);
  race.holdAtGate = true;
  engine.runTicks(120); // countdown: nothing moves
  const atGate = race.states.map((x) => x.courseProgress);
  race.holdAtGate = false;
  while (!race.isFinished && engine.tick < 60 * 400) engine.runTicks(60);
  return { race, result: race.result(), inputs: rec.inputs, tel, atGate };
}

describe('Phase 5: a full race from gate to result', () => {
  const run = play(spec(6), { restrain: 0.3, kickAt: 450, strokePhaseError: 0, whipEvery: 2, whipWithin: 250 });

  it('holds the field at the gate during the countdown, then runs to the finish', () => {
    expect(run.atGate.every((p) => p === 0)).toBe(true);
    expect(run.result.finished).toBe(true);
    const me = run.result.runners.find((x) => x.index === 6)!;
    expect(me.external).toBe(true);
    expect(Number.isFinite(me.time)).toBe(true);
    expect(me.last600).toBeGreaterThan(30);
  });

  it('records telemetry for every horse through to the line', () => {
    const fell = new Set(run.result.runners.filter((x) => x.fell).map((x) => x.index));
    for (const [hi, series] of run.tel.samples.entries()) {
      expect(series.length).toBeGreaterThan(100);
      for (let i = 1; i < series.length; i++) expect(series[i]!.t).toBeGreaterThan(series[i - 1]!.t);
      if (!fell.has(hi)) expect(series.at(-1)!.progress).toBeGreaterThanOrEqual(1595); // a horse that came down stops where it fell
      expect(series.every((s) => s.rank >= 1 && s.rank <= 18)).toBe(true);
    }
  });

  it('counts contacts per horse (not a placeholder)', () => {
    const total = run.result.runners.reduce((a, x) => a + x.contacts, 0);
    expect(total).toBeGreaterThan(0);
  });

  it('replays exactly: same seed + recorded inputs ⇒ identical race', () => {
    const replay = buildReplay({ spec: spec(6), inputs: run.inputs }, repo);
    const engine = new GameEngine();
    engine.addSystem(replay);
    while (!replay.isFinished && engine.tick < 60 * 400) engine.runTicks(60);
    const a: RaceResult = run.result;
    const b = replay.result();
    expect(b.runners.map((x) => [x.index, x.time])).toEqual(a.runners.map((x) => [x.index, x.time]));
    expect(replay.states).toEqual(run.race.states);
  });

  it('replays exactly across several seeds, distances and riding styles (§14 再現性)', () => {
    const cases: [string, number, ScriptOptions][] = [
      ['rp-1', 1200, { restrain: 0.5, kickAt: 300, strokePhaseError: 0.2 }],
      ['rp-2', 1400, { restrain: 0, kickAt: 800, strokePhaseError: null, whipEvery: 0.5, whipWithin: 400 }],
      ['rp-3', 1000, { restrain: 0.2, kickAt: 400, strokePhaseError: 0, correctHang: 1.5 }],
    ];
    for (const [seed, d, o] of cases) {
      const live = play(spec(3, seed, d), o);
      const rep = buildReplay({ spec: spec(3, seed, d), inputs: live.inputs }, repo);
      const e = new GameEngine();
      e.addSystem(rep);
      while (!rep.isFinished && e.tick < 60 * 300) e.runTicks(60);
      expect(rep.result()).toEqual(live.result);
    }
  }, 60_000);

  it('a spectated race (no player) is fully reproducible from its spec alone', () => {
    const go = () => {
      const r = buildRace(spec(-1, 'spectate', 1200), repo);
      const e = new GameEngine();
      e.addSystem(r);
      while (!r.isFinished && e.tick < 60 * 300) e.runTicks(60);
      return r.result();
    };
    expect(go()).toEqual(go());
  });
});

describe('Phase 5: riding evaluation (spec §14)', () => {
  const idx = FIELD.findIndex((h) => h.abilities.temperament >= 60);
  const pot = potentialTime(FIELD[idx]!, undefined, TOTO, 1600, 'firm');
  const evalOf = (o: ScriptOptions, seed: string) => {
    const r = play(spec(idx, seed), o);
    const me = r.result.runners.find((x) => x.index === idx)!;
    return { ev: evaluateRide(me, r.tel.samples[idx]!, 1600, pot), place: me.place };
  };
  const good = evalOf({ restrain: 0.35, kickAt: 450, strokePhaseError: 0, whipEvery: 2, whipWithin: 250 }, 'ev-1');
  const bad = evalOf({ restrain: 0, kickAt: 1300, strokePhaseError: 0.5, whipEvery: 0.3, whipWithin: 1300 }, 'ev-1');

  it('scores every item 0–100 with a comment, and grades the whole', () => {
    for (const e of [good.ev, bad.ev]) {
      expect(e.items).toHaveLength(7);
      for (const it of e.items) {
        expect(it.score).toBeGreaterThanOrEqual(0);
        expect(it.score).toBeLessThanOrEqual(100);
        expect(it.comment.length).toBeGreaterThan(3);
      }
      expect(['S', 'A', 'B', 'C', 'D']).toContain(e.grade);
    }
    expect(Number.isFinite(pot)).toBe(true);
  });

  it('a good ride scores clearly higher than a bad ride on the same horse', () => {
    expect(good.ev.overall).toBeGreaterThan(bad.ev.overall + 10);
    const item = (e: typeof good.ev, k: string) => e.items.find((x) => x.key === k)!.score;
    expect(item(good.ev, 'composure')).toBeGreaterThan(item(bad.ev, 'composure'));
    expect(item(good.ev, 'technique')).toBeGreaterThan(item(bad.ev, 'technique'));
    expect(item(good.ev, 'timing')).toBeGreaterThan(item(bad.ev, 'timing'));
  });

  it('is about the ride, not the place: the finishing place is not an input', () => {
    const r = play(spec(idx, 'ev-2'), { restrain: 0.35, kickAt: 450, strokePhaseError: 0 });
    const me = r.result.runners.find((x) => x.index === idx)!;
    const a = evaluateRide(me, r.tel.samples[idx]!, 1600, pot);
    const b = evaluateRide({ ...me, place: 18 }, r.tel.samples[idx]!, 1600, pot);
    expect(b).toEqual(a);
  });
});
