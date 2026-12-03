import { describe, expect, it } from 'vitest';
import { perceive } from '../../ai/PerceptionSystem';
import { planPath } from '../../ai/PathPlanner';
import { personalityOf } from '../../ai/PersonalityModel';
import { TacticalPlanner, evenPaceSpeed } from '../../ai/TacticalPlanner';
import { DEFAULT_RACE_CONFIG as RC } from '../../config/RaceConfig';
import type { RiderFeedback } from '../../controller/PlayerController';
import { RandomGenerator } from '../../core/RandomGenerator';
import type { HorseRaceState } from '../../core/Types';
import { ContactModel } from '../../physics/ContactModel';
import { draftingSaving } from '../../physics/DraftingModel';
import { FinishJudge, marginLabel } from '../../racing/FinishJudge';
import { computePack } from '../../racing/PackFormation';
import { AI_JOCKEYS, BALANCED, physicsFor } from '../helpers/fixtures';

const mk = (progress: number, lane: number, speed = 16): HorseRaceState => {
  const s = physicsFor().createInitialState(lane, progress);
  s.speed = speed;
  return s;
};

describe('PackFormation', () => {
  it('finds the horse ahead in the same path and the room either side', () => {
    const states = [mk(100, 3), mk(104, 3.3), mk(100, 1.5), mk(100, 4.5), mk(90, 8)];
    const pack = computePack(states, states.map(() => true), 28, RC, 0.6);
    expect(pack[0]!.aheadIndex).toBe(1);
    expect(pack[0]!.clearAhead).toBeCloseTo(4 - RC.bodyLength);
    expect(pack[0]!.isBlocked).toBe(true); // boxed in: horse ahead, horses inside and outside
    expect(pack[4]!.aheadIndex).toBe(-1);
    expect(pack[4]!.isBlocked).toBe(false);
    expect(pack[1]!.gapBehindAny).toBeCloseTo(4);
  });

  it('a horse with room outside is not blocked', () => {
    const states = [mk(100, 3), mk(104, 3), mk(100, 1.5)];
    const pack = computePack(states, [true, true, true], 28, RC, 0.6);
    expect(pack[0]!.isBlocked).toBe(false);
    expect(pack[0]!.roomOut).toBeGreaterThan(5);
  });

  it('ignores inactive (finished) horses', () => {
    const states = [mk(100, 3), mk(103, 3)];
    expect(computePack(states, [true, false], 28, RC, 0.6)[0]!.aheadIndex).toBe(-1);
  });
});

describe('ContactModel', () => {
  it('limits a follower to the leader speed as the gap closes', () => {
    const c = new ContactModel(RC);
    const leader = mk(103, 3, 15);
    const follower = mk(100, 3, 17);
    expect(c.blockingSpeedLimit(follower, leader, 10)).toBe(Infinity);
    const near = c.blockingSpeedLimit(follower, leader, 1.5);
    expect(near).toBeGreaterThan(15);
    expect(c.blockingSpeedLimit(follower, leader, RC.followGap)).toBeCloseTo(15);
  });

  it('pushes horses alongside apart without bouncing and respects the rail', () => {
    const c = new ContactModel(RC);
    const a = mk(100, 2.0);
    const b = mk(100.5, 2.3);
    a.lateralVelocity = 0.5;
    b.lateralVelocity = -0.5;
    const touched = c.resolve([a, b], [true, true], 0.6, 27.4);
    expect(touched).toEqual([true, true]);
    expect(Math.abs(b.lane - a.lane)).toBeCloseTo(RC.bodyWidth, 6);
    expect(a.lateralVelocity).toBeLessThanOrEqual(0);
    expect(b.lateralVelocity).toBeGreaterThanOrEqual(0);
    const r1 = mk(100, 0.6);
    const r2 = mk(100, 0.9);
    c.resolve([r1, r2], [true, true], 0.6, 27.4);
    expect(r1.lane).toBeGreaterThanOrEqual(0.6);
    expect(r2.lane - r1.lane).toBeCloseTo(RC.bodyWidth, 6);
    expect(c.contacts).toBe(4);
  });

  it('holds a horse that ran into one ahead behind it', () => {
    const c = new ContactModel(RC);
    const behind = mk(100, 3, 17);
    const ahead = mk(102, 3.1, 15);
    c.resolve([behind, ahead], [true, true], 0.6, 27.4);
    expect(ahead.courseProgress - behind.courseProgress).toBeCloseTo(RC.bodyLength);
    expect(behind.speed).toBeCloseTo(15, 1);
  });
});

describe('DraftingModel', () => {
  it('saves most right behind a horse at speed, nothing far back or slow', () => {
    expect(draftingSaving(0.5, 17, RC)).toBeGreaterThan(0.09);
    expect(draftingSaving(3, 17, RC)).toBeLessThan(draftingSaving(0.5, 17, RC));
    expect(draftingSaving(10, 17, RC)).toBe(0);
    expect(draftingSaving(Infinity, 17, RC)).toBe(0);
    expect(draftingSaving(1, 5, RC)).toBeLessThan(0.02);
  });
});

describe('FinishJudge', () => {
  it('interpolates crossing times and labels margins', () => {
    const j = new FinishJudge(2000);
    expect(j.check(0, 1990, 1999, 120, 1 / 60, 17)).toBe(false);
    expect(j.check(0, 1999, 2001, 120.5, 0.5, 17)).toBe(true);
    expect(j.check(0, 2001, 2010, 121, 0.5, 17)).toBe(false); // only once
    j.check(1, 1998, 2002, 120.6, 0.5, 17);
    const o = j.ordered();
    expect(o[0]!.index).toBe(0);
    expect(o[0]!.time).toBeCloseTo(120.25);
    expect(o[1]!.lengthsBehindPrev).toBeGreaterThan(0);
    expect([0.01, 0.05, 0.15, 0.3, 0.5, 0.8, 1.0, 1.26, 2.4, 4.2, 12].map(marginLabel)).toEqual([
      '同着', 'ハナ', 'アタマ', 'クビ', '1/2', '3/4', '1', '1 1/4', '2 1/2', '4', '大差',
    ]);
  });
});

describe('AI layers', () => {
  const p = personalityOf(AI_JOCKEYS[0]!);
  const fb = (over: Partial<RiderFeedback> = {}): RiderFeedback => ({
    stridePhase: 0, strideFrequency: 2.3, rhythmSync: 0.5, composure: 0.8, composureLabel: '良好',
    handFeel: 0.6, handFeelLabel: '普通', focus: 1, whipHabituation: 0, whipBoost: 0, hang: 0, ...over,
  });

  it('perception is limited in range and noisier for a weak observer', () => {
    const states = [mk(100, 3), mk(110, 3), mk(200, 3), mk(80, 3)];
    const seen = perceive(0, states, [true, true, true, true], 1, new RandomGenerator(1));
    expect(seen.map((s) => s.index)).toEqual([1]);
    expect(seen[0]!.ds).toBeCloseTo(10, 9);
    const err = (pn: number) => {
      const rng = new RandomGenerator(2);
      let e = 0;
      for (let k = 0; k < 500; k++) e += Math.abs(perceive(0, states, [true, true, true, true], pn, rng)[0]!.ds - 10);
      return e;
    };
    expect(err(0.1)).toBeGreaterThan(err(0.9) * 3);
  });

  it('path planner: goes round a slow horse when making a move, tucks in behind when not', () => {
    const base = { lane: 3, speed: 17, minLane: 0.6, maxLane: 27.4, curvatureAhead: 0, bodyLength: RC.bodyLength, bodyWidth: RC.bodyWidth };
    const slowAhead = [{ index: 1, ds: 4, dd: 0, speed: 15 }];
    const move = planPath({ ...base, wantProgress: true, others: slowAhead }, p, 3);
    expect(Math.abs(move.target - 3)).toBeGreaterThan(0.9);
    // (a horse already on the rail sits in behind one ahead of it; further out the rail is wanted, as on a real track)
    const sit = planPath({ ...base, lane: 0.6, wantProgress: false, others: [{ index: 1, ds: 5, dd: 0, speed: 17 }] }, p, 0.6);
    expect(sit.target).toBe(0.6);
  });

  it('path planner will not cut across a horse alongside', () => {
    const base = { lane: 3, speed: 17, minLane: 0.6, maxLane: 27.4, curvatureAhead: 0, bodyLength: RC.bodyLength, bodyWidth: RC.bodyWidth };
    const res = planPath({ ...base, wantProgress: true, others: [{ index: 1, ds: 3, dd: 0, speed: 15 }, { index: 2, ds: 0, dd: 1.0, speed: 17 }] }, { ...p, riskTolerance: 0 }, 3);
    const out = res.scores.find((s) => s.lane > 4)!;
    expect(out.feasible).toBe(false);
    expect(res.target).toBeLessThanOrEqual(3);
  });

  it('tactics: kicks earlier with a strong 手応え, later with an empty one', () => {
    const t = () => new TacticalPlanner('midpack', p, 0.5, 0.6, 0.6, 0);
    const input = (remaining: number, handFeel: number) => ({
      remaining, distance: 2000, rankFraction: 0.5, speed: 16, isLeading: false, clearAhead: 3, fb: fb({ handFeel }), isBlocked: false,
    });
    const k = t().kickDistance;
    expect(t().decide(input(k * 1.2, 0.8)).phase).toBe('kick');
    expect(t().decide(input(k * 1.2, 0.5)).phase).toBe('position');
    expect(t().decide(input(k * 0.9, 0.2)).phase).toBe('position');
    expect(t().decide(input(k * 0.55, 0.2)).phase).toBe('kick');
  });

  it('tactics: holds harder when ahead of its target place, stays in touch when dropping off', () => {
    const t = new TacticalPlanner('closer', p, 0.5, 0.6, 0.6, 0);
    const base = { remaining: 1500, distance: 2000, speed: 16, isLeading: false, fb: fb(), isBlocked: false };
    const ahead = t.decide({ ...base, rankFraction: 0.3, clearAhead: 2 });
    const behind = t.decide({ ...base, rankFraction: 0.95, clearAhead: 2 });
    expect(ahead.restrain).toBeGreaterThan(behind.restrain);
    const drifting = t.decide({ ...base, rankFraction: 0.85, clearAhead: 15 });
    expect(drifting.restrain).toBeLessThan(0.2);
  });

  it('even-pace judgement is plausible and falls with distance', () => {
    const phys = physicsFor(BALANCED);
    const v2000 = evenPaceSpeed(phys.stamina, phys.profile, 2000);
    const v3000 = evenPaceSpeed(phys.stamina, phys.profile, 3000);
    expect(v2000).toBeGreaterThan(phys.profile.criticalSpeed);
    expect(v2000).toBeLessThan(phys.profile.vMax);
    expect(v3000).toBeLessThan(v2000);
  });
});
