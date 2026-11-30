/**
 * Phase 6 (spec §17): 新人から重賞・GⅠまでキャリアを進められる。
 */
import { describe, expect, it } from 'vitest';
import { checkAchievements } from '../../career/AchievementManager';
import { horseRating, reputation } from '../../career/CareerProgression';
import { WEEKS_PER_YEAR, isGraded } from '../../career/CareerTypes';
import { considerMainJockey, ownerTrustDelta } from '../../career/OwnerRelations';
import { MIN_REPUTATION } from '../../career/RaceEntryManager';
import { followedInstruction, trainerTrustDelta } from '../../career/TrainerRelations';
import { RandomGenerator } from '../../core/RandomGenerator';
import { growthFactor } from '../../horse/HorseDevelopment';
import { gainExperience } from '../../jockey/JockeyExperience';
import type { RunnerResult } from '../../racing/RaceResult';
import { RidingPlans, runSolo } from '../../simulation/SoloRun';
import { BALANCED, ROOKIE, TOTO } from '../helpers/fixtures';
import { rankIndex, trophies } from '../../career/Goals';
import { careerCtx, newCareer } from '../helpers/career';

describe('career world', () => {
  it('is generated deterministically with horses in every class', () => {
    const a = newCareer('w');
    const b = newCareer('w');
    expect(a.state).toEqual(b.state);
    const classes = new Set(a.state.horses.map((h) => h.horseClass));
    expect([...classes].sort()).toEqual(['c1', 'c2', 'c3', 'maiden', 'open']);
    expect(a.state.horses.length).toBeGreaterThan(150);
    expect(a.player.record.rides).toBe(0);
    expect(a.state.jockeys.filter((j) => !j.isPlayer)).toHaveLength(160);
    expect(new Set(a.state.horses.map((h) => h.data.name)).size).toBe(a.state.horses.length);
  });

  it('growth: early types peak and decline sooner than late types; ability never collapses', () => {
    expect(growthFactor('early', 3)).toBeGreaterThan(growthFactor('late', 3));
    expect(growthFactor('late', 5.5)).toBeGreaterThan(growthFactor('early', 5.5));
    expect(growthFactor('sustained', 6.2)).toBe(1);
    expect(growthFactor('normal', 9)).toBeGreaterThanOrEqual(0.7);
    for (const t of ['early', 'normal', 'late', 'sustained'] as const) {
      let prev = 0;
      for (let age = 2; age <= 3.5; age += 0.25) {
        expect(growthFactor(t, age)).toBeGreaterThanOrEqual(prev);
        prev = growthFactor(t, age);
      }
    }
  });

  it('calendar: three races a week, graded features on their weeks', () => {
    const cal = careerCtx().calendar;
    for (let w = 0; w < WEEKS_PER_YEAR; w++) expect(cal.racesForWeek(w)).toHaveLength(3);
    expect(cal.racesForWeek(13)[2]).toMatchObject({ raceClass: 'g1', name: '若葉グランプリ' }); // week 14 of the year
    expect(cal.racesForWeek(0)[2]!.raceClass).toBe('open');
    expect(cal.racesForWeek(7)).toEqual(cal.racesForWeek(7));
    expect(cal.upcomingGraded(0, 3).every((g) => isGraded(g.raceClass))).toBe(true);
  });
});

describe('bookings and offers', () => {
  it('every race has a valid field with one jockey per horse', () => {
    const cm = newCareer('b');
    for (const r of cm.state.races) {
      expect(r.horseIds.length).toBeGreaterThanOrEqual(6);
      expect(r.horseIds.length).toBeLessThanOrEqual(14);
      expect(new Set(r.jockeyIds).size).toBe(r.jockeyIds.length);
      expect(r.instructions).toHaveLength(r.horseIds.length);
    }
  });

  it('a rookie gets lower-grade rides (from the home stable) but no graded rides', () => {
    const cm = newCareer('b');
    let rookieGraded = 0;
    let homeRides = 0;
    for (let w = 0; w < 20; w++) {
      for (const o of cm.state.offers) {
        const r = cm.race(o.raceId);
        if (isGraded(r.raceClass)) rookieGraded++;
        if (cm.horse(o.horseId).trainerId === cm.state.homeTrainerId) homeRides++;
        cm.respond(o.raceId, true);
      }
      for (const p of cm.pendingRides()) cm.quickPlayerRace(p.race.id);
      cm.advanceWeek();
    }
    expect(rookieGraded).toBe(0);
    expect(homeRides).toBeGreaterThan(5);
    expect(MIN_REPUTATION.g1).toBeGreaterThan(reputation(cm.state.jockeys.find((j) => j.isPlayer)!, 0));
  });

  it('declining an offer re-books the horse to an AI jockey; accepting adds a pending ride', () => {
    const cm = newCareer('c');
    const offers = cm.state.offers.slice(0, 2);
    expect(offers.length).toBeGreaterThan(0);
    cm.respond(offers[0]!.raceId, false);
    const r = cm.race(offers[0]!.raceId);
    expect(r.jockeyIds[r.horseIds.indexOf(offers[0]!.horseId)]).not.toBe('player');
    if (offers[1] && offers[1].raceId !== offers[0]!.raceId) {
      cm.respond(offers[1].raceId, true);
      expect(cm.pendingRides().map((p) => p.horseId)).toContain(offers[1].horseId);
      expect(() => cm.advanceWeek()).toThrow(/ride the accepted races first/);
    }
  });
});

describe('relations', () => {
  const runner = (over: Partial<RunnerResult>): RunnerResult => ({
    place: 5, index: 0, gate: 1, horseId: 'h', horseName: 'h', jockeyId: 'player', runningStyle: 'stalker', time: 100, margin: '', marginLengths: 0,
    meanLane: 2, placeAt: [3, 3, 3], blockedSeconds: 0, contacts: 0, overtakes: 0, meanKakari: 0.3, finalStamina: 0.05,
    extraDistance: 10, last600: 36, behindAtHalf: 5, kickAt: null, external: true, ...over,
  });

  it('trust is judged against expectations: a good ride on a weak horse earns trust', () => {
    const weakGood = ownerTrustDelta(6, 13, 14, 'c1', 75);
    const strongBad = ownerTrustDelta(6, 1, 14, 'c1', 40);
    expect(weakGood).toBeGreaterThan(0);
    expect(strongBad).toBeLessThan(0);
    expect(ownerTrustDelta(1, 3, 14, 'g1', 70)).toBeGreaterThan(ownerTrustDelta(1, 3, 14, 'c1', 70));
  });

  it('trainers weigh their instructions, stricter trainers more', () => {
    const strict = { id: 't', name: 't', strictness: 0.9 };
    const easy = { id: 't', name: 't', strictness: 0.2 };
    expect(followedInstruction('front', runner({ placeAt: [2, 2, 2] }), 14)).toBe(true);
    expect(followedInstruction('front', runner({ placeAt: [10, 8, 5] }), 14)).toBe(false);
    expect(followedInstruction('settle', runner({ meanKakari: 0.6 }), 14)).toBe(false);
    expect(followedInstruction('closer', runner({ placeAt: [12, 10, 4] }), 14)).toBe(true);
    expect(followedInstruction('free', null, 14)).toBeNull();
    const ignored = (t: typeof strict) => trainerTrustDelta(t, 5, 5, 14, 60, false);
    expect(ignored(strict)).toBeLessThan(ignored(easy));
    expect(trainerTrustDelta(strict, 5, 5, 14, 60, true)).toBeGreaterThan(ignored(strict));
  });

  it('main jockey depends on owner policy and the competition, not a fixed threshold', () => {
    const cm = newCareer('m');
    const h = { ...cm.state.horses[0]!, playerRides: 3, mainJockeyId: null };
    const base = { horse: h, ownerTrust: 70, trainerTrust: 60, playerRep: 10, rivalRep: 40, lastPlace: 5 };
    const rate = (policy: 'loyal' | 'results' | 'bigName', over = {}) => {
      let n = 0;
      for (let k = 0; k < 400; k++) if (considerMainJockey({ ...base, ...over, owner: { id: 'o', name: 'o', policy } }, new RandomGenerator(k)) === 'appoint') n++;
      return n / 400;
    };
    expect(rate('loyal')).toBeGreaterThan(rate('bigName'));
    expect(rate('results', { lastPlace: 1 })).toBeGreaterThan(rate('results', { lastPlace: 9 }));
    expect(rate('loyal', { ownerTrust: 40 })).toBe(0);
    expect(considerMainJockey({ ...base, horse: { ...h, mainJockeyId: 'player' }, ownerTrust: 20, owner: { id: 'o', name: 'o', policy: 'results' } }, new RandomGenerator(1))).toBe('dismiss');
  });
});

describe('growth and achievements', () => {
  it('skills grow with rides, faster in big races and from good rides, with diminishing returns', () => {
    const s = ROOKIE.skills;
    const once = gainExperience(s, 'maiden', null);
    expect(once.restraint).toBeGreaterThan(s.restraint);
    expect(gainExperience(s, 'g1', null).restraint).toBeGreaterThan(once.restraint);
    const high = { ...s, restraint: 95 };
    expect(gainExperience(high, 'maiden', null).restraint - 95).toBeLessThan(once.restraint - s.restraint);
  });

  it('the apprentice allowance (減量) makes the horse faster in the physics', () => {
    const plan = RidingPlans.holdThenKick(0.93, 400);
    const normal = runSolo({ horse: BALANCED, course: TOTO, distance: 1600, going: 'firm', plan });
    const light = runSolo({ horse: BALANCED, course: TOTO, distance: 1600, going: 'firm', plan, day: { condition: 0.5, motivation: 0.5, weightDelta: -3 } });
    expect(light.finishTime).toBeLessThan(normal.finishTime);
    expect(normal.finishTime - light.finishTime).toBeLessThan(1);
  });

  it('records achievements once', () => {
    const cm = newCareer('a');
    cm.player.record.rides = 1;
    expect(checkAchievements(cm.state)).toContain('first-ride');
    expect(checkAchievements(cm.state)).toEqual([]);
  });
});

describe('Phase 6 acceptance: from rookie to graded races and G1', () => {
  it('a rookie who keeps riding wins, gets graded rides, wins a graded race and rides in a G1 within three seasons', () => {
    const cm = newCareer('sim');
    const startSkills = { ...cm.player.skills };
    for (let w = 0; w < 3 * WEEKS_PER_YEAR; w++) {
      for (const o of cm.state.offers) cm.respond(o.raceId, true);
      for (const p of cm.pendingRides()) cm.quickPlayerRace(p.race.id);
      cm.advanceWeek();
    }
    const p = cm.player;
    const ach = cm.state.achievements.map((a) => a.id);
    expect(p.record.wins).toBeGreaterThan(10);
    expect(ach).toEqual(expect.arrayContaining(['first-win', 'first-graded-ride', 'first-graded-win', 'first-g1-ride']));
    const firstGraded = cm.state.achievements.find((a) => a.id === 'first-graded-ride')!.week;
    expect(firstGraded).toBeGreaterThan(26); // not in the first half season
    expect(p.skills.restraint).toBeGreaterThan(startSkills.restraint + 20);
    expect(cm.state.week).toBe(3 * WEEKS_PER_YEAR);
    // Phase 10-G: the graded wins are on the shelf, the rank was kept, goals were reached once each
    expect(trophies(cm.state).length).toBe(p.record.gradedWins);
    expect(cm.state.rank).toBe(rankIndex(p.record));
    const ids = (cm.state.goalsDone ?? []).map((d) => d.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain('first-graded');
    // horses aged: new crops arrived, old horses retired
    expect(cm.state.horses.some((h) => h.retired)).toBe(true);
    expect(cm.state.horses.length).toBeGreaterThan(200);
  });

  it('a week ridden in full physics (おまかせ) updates the career with an evaluation', () => {
    const cm = newCareer('full');
    const o = cm.state.offers[0]!;
    cm.respond(o.raceId, true);
    const before = cm.player.record.rides;
    const { result, evaluation, outcome } = cm.autoRide(o.raceId);
    expect(result.finished).toBe(true);
    expect(evaluation.items).toHaveLength(7);
    expect(cm.player.record.rides).toBe(before + 1);
    expect(cm.state.history.at(-1)).toMatchObject({ raceId: o.raceId, evaluation: evaluation.overall, auto: true });
    expect(outcome.place).toBeGreaterThanOrEqual(1);
    expect(outcome.skillsAfter.restraint).toBeGreaterThan(outcome.skillsBefore.restraint);
    cm.advanceWeek();
    expect(cm.state.week).toBe(1);
    // horses that ran got tired, ratings reflect it
    const ran = cm.horse(o.horseId);
    expect(ran.record.starts).toBe(1);
    expect(horseRating(ran, 1)).toBeLessThan(horseRating({ ...ran, fatigue: 0 }, 1));
  }, 30_000);
});
