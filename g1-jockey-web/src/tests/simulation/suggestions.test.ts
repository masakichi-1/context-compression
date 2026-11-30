import { describe, expect, it } from 'vitest';
import { newCareer } from '../helpers/career';
import { applyPlan, evaluateSuggestion, settlePlan } from '../../career/Suggestions';
import { selectField } from '../../career/RaceEntryManager';
import { RandomGenerator } from '../../core/RandomGenerator';
import type { CareerState } from '../../career/CareerTypes';

/** A career with one horse the player is 主戦 of, its connections' trust set as asked. */
function setup(trust: number, fatigue: number, seed = 's') {
  const cm = newCareer(seed);
  const s = cm.state;
  const h = s.horses.find((x) => !x.retired)!;
  h.mainJockeyId = s.playerId;
  h.fatigue = fatigue;
  h.playerRides = 4;
  s.trust.trainers[h.trainerId] = trust;
  s.trust.owners[h.ownerId] = trust;
  return { cm, s, h };
}

const rate = (trust: number, fatigue: number, kind: 'rest' | 'front'): number => {
  let ok = 0;
  const N = 60;
  for (let k = 0; k < N; k++) {
    const { s, h } = setup(trust, fatigue, `r${k}`);
    if (evaluateSuggestion(s, h, kind).accepted) ok++;
  }
  return ok / N;
};

describe('進言 (Phase 10-G)', () => {
  it('is more often accepted with trust and a tired horse than with little trust and a fresh one, and can be refused', () => {
    const good = rate(80, 0.8, 'rest');
    const bad = rate(20, 0.05, 'rest');
    expect(good).toBeGreaterThan(0.8);
    expect(bad).toBeLessThan(0.2);
    // a tactic is harder to get than a rest the horse needs
    expect(rate(50, 0.3, 'front')).toBeLessThan(good);
  });

  it('gives the reasons: trust, the horse and the connections each weigh in, and the refusal says why', () => {
    const { s, h } = setup(20, 0.05, 'why');
    const r = evaluateSuggestion(s, h, 'rest');
    expect(r.accepted).toBe(false);
    const text = r.reasons.map((x) => x.text).join('|');
    expect(text).toContain('調教師');
    expect(text).toContain('馬主');
    expect(text).toContain('元気');
    expect(r.message).toContain('見送');
    expect(r.reasons.some((x) => x.value < 0)).toBe(true);
    expect(r.reasons.some((x) => x.value > 0 || x.text)).toBe(true);
  });

  it('a graded race is refused for a horse that is not open-class, whatever the trust', () => {
    const { s, h } = setup(100, 0, 'g');
    h.horseClass = 'c1';
    for (let k = 0; k < 10; k++) {
      s.week = k * 5;
      expect(evaluateSuggestion(s, h, 'graded').accepted).toBe(false);
    }
  });

  it('asking again too soon counts against it', () => {
    const { cm, s, h } = setup(60, 0.7, 'again');
    const first = cm.suggest(h.data.id, 'rest');
    expect(first.reasons.some((r) => r.text.includes('進言した'))).toBe(false);
    const before = s.trust.trainers[h.trainerId]!;
    const second = cm.suggest(h.data.id, 'front');
    expect(second.reasons.some((r) => r.text.includes('今週すでに進言'))).toBe(true);
    expect(s.trust.trainers[h.trainerId]!).toBeLessThan(before);
    expect(s.suggestions).toHaveLength(2);
  });

  it('only the 主戦 can suggest', () => {
    const { cm, s } = setup(60, 0.5, 'main');
    const other = s.horses.find((x) => x.mainJockeyId !== s.playerId && !x.retired)!;
    expect(() => cm.suggest(other.data.id, 'rest')).toThrow(/主戦/);
  });

  it('an accepted rest keeps the horse out of the fields and lowers its tiredness; the plan clears with time and after the race', () => {
    const { s, h } = setup(90, 0.8, 'plan');
    applyPlan(s, h, 'rest');
    expect(h.fatigue).toBeCloseTo(0.55, 5);
    expect(h.plan!.restUntil).toBe(s.week + 3);
    const slot = { name: 't', raceClass: (h.horseClass === 'open' ? 'open' : h.horseClass) as never, courseId: 'x', distance: 1600, going: 'firm' as const };
    h.fatigue = 0;
    const field = selectField(s, slot, new RandomGenerator('f'));
    expect(field.includes(h)).toBe(false);
    s.week += 3;
    settlePlan(s, h, null);
    expect(h.plan).toBeUndefined();
    // a tactic or a distance is used once
    applyPlan(s, h, 'closer');
    applyPlan(s, h, 'shorter');
    expect(h.plan).toMatchObject({ tactic: 'closer', distance: 'shorter' });
    settlePlan(s, h, { graded: false });
    expect(h.plan).toBeUndefined();
  });

  it('the agreed tactic becomes the horse\'s instruction in its next race', () => {
    const cm = newCareer('tactic');
    const s = cm.state;
    const race = s.races[0]!;
    const hid = race.horseIds[0]!;
    // plan the horse (as if suggested) and rebuild this week's races: the instruction for it is the tactic
    const h = cm.horse(hid);
    applyPlan(s, h, 'closer');
    cm.prepareWeek();
    const r2 = s.races.find((r) => r.horseIds.includes(hid));
    expect(r2).toBeDefined(); // a tactic does not change who is entered
    expect(r2!.instructions[r2!.horseIds.indexOf(hid)]).toBe('closer');
  });

  it('plans and the log survive a save', async () => {
    const { s, h } = setup(80, 0.8, 'save');
    applyPlan(s, h, 'rest');
    s.suggestions = [{ week: 0, horseId: h.data.id, kind: 'rest', accepted: true }];
    const { careerStateSchema } = await import('../../save/SaveSchema');
    const back = careerStateSchema.parse(JSON.parse(JSON.stringify(s))) as CareerState;
    expect(back.horses.find((x) => x.data.id === h.data.id)!.plan).toEqual(h.plan);
    expect(back.suggestions).toEqual(s.suggestions);
  });
});
