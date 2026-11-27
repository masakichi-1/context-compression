/**
 * Phase 1 acceptance (spec §17 Phase 1):
 *  - 馬の走行が安定する
 *  - 抑えと追いで挙動が変わる
 *  - 疲労による能力低下が確認できる
 *  - 異常な数値が発生しない
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_PHYSICS_CONFIG as CFG } from '../../config/PhysicsConfig';
import { RandomGenerator } from '../../core/RandomGenerator';
import type { Going } from '../../core/Types';
import type { HorseData } from '../../horse/HorseEntity';
import { NORMAL_RACE_DAY } from '../../horse/HorseEntity';
import { HorsePhysics } from '../../physics/HorsePhysics';
import { RaceCourse } from '../../racing/RaceCourse';
import { RidingPlans, runSolo, type RidingPlan } from '../../simulation/SoloRun';
import { BALANCED, NISHI, SAMPLE_HORSES, TOTO, variant } from '../helpers/fixtures';

const solo = (horse: HorseData, distance: number, plan: RidingPlan, going: Going = 'firm', course = TOTO) =>
  runSolo({ horse, course, distance, going, plan, sampleEvery: 6 });

describe('Phase 1: stable running', () => {
  it('every sample horse finishes 1200–3000 m on both courses with realistic times', () => {
    for (const horse of SAMPLE_HORSES) {
      for (const [course, distance] of [[TOTO, 1200], [TOTO, 2000], [TOTO, 3000], [NISHI, 1400]] as const) {
        const r = solo(horse, distance, RidingPlans.holdThenKick(0.92, 400), 'firm', course);
        expect(r.finished).toBe(true);
        const avg = distance / r.finishTime;
        expect(avg).toBeGreaterThan(14.5); // > 52 km/h
        expect(avg).toBeLessThan(18.5); // < 67 km/h
      }
    }
  });

  it('holds a steady cruising speed on a flat straight (no oscillation)', () => {
    const r = solo(BALANCED, 2000, RidingPlans.constant(0.9));
    const cruise = r.samples.filter((s) => s.t > 10 && s.t < 30).map((s) => s.speed);
    const max = Math.max(...cruise);
    const min = Math.min(...cruise);
    expect(max - min).toBeLessThan(0.6);
  });

  it('is deterministic', () => {
    const a = solo(BALANCED, 2000, RidingPlans.holdThenKick(0.9, 500));
    const b = solo(BALANCED, 2000, RidingPlans.holdThenKick(0.9, 500));
    expect(a.finishTime).toBe(b.finishTime);
    expect(a.finalState).toEqual(b.finalState);
  });
});

describe('Phase 1: 抑え and 追い change the outcome', () => {
  it('going all-out from the gate at 2000 m loses clearly to a held ride', () => {
    const allOut = solo(BALANCED, 2000, RidingPlans.constant(1));
    const held = solo(BALANCED, 2000, RidingPlans.holdThenKick(0.94, 400));
    expect(allOut.finishTime - held.finishTime).toBeGreaterThan(1.5);
    // The all-out horse is fastest early but slowest late (it fades).
    const last400 = (r: typeof allOut) => r.finishTime - r.splits.find((s) => s.distance === 1600)!.time;
    expect(last400(allOut)).toBeGreaterThan(last400(held) + 2);
    expect(allOut.splits[2]!.time).toBeLessThan(held.splits[2]!.time);
  });

  it('kicking too early fades; kicking too late leaves reserve unused', () => {
    const cruise = 0.92;
    const times = [200, 600, 1000, 1600].map((k) => solo(BALANCED, 2000, RidingPlans.holdThenKick(cruise, k)));
    const early = times[3]!;
    const best = Math.min(...times.map((t) => t.finishTime));
    expect(early.finishTime - best).toBeGreaterThan(0.5);
    expect(early.finalState.stamina).toBeLessThan(0.1);
    // With an over-conservative cruise, a late kick finishes with a lot of reserve left.
    const timid = solo(BALANCED, 2000, RidingPlans.holdThenKick(0.84, 200));
    expect(timid.finalState.stamina).toBeGreaterThan(0.2);
    expect(timid.finishTime - best).toBeGreaterThan(3);
  });

  it('the best kick point depends on how much was saved earlier', () => {
    const bestKick = (cruise: number) => {
      let best = { k: 0, t: Infinity };
      for (const k of [200, 400, 600, 800, 1000, 1200, 1400]) {
        const t = solo(BALANCED, 2000, RidingPlans.holdThenKick(cruise, k)).finishTime;
        if (t < best.t) best = { k, t };
      }
      return best.k;
    };
    expect(bestKick(0.88)).toBeGreaterThan(bestKick(0.96));
  });
});

describe('Phase 1: fatigue degrades performance', () => {
  it('a fading horse shortens its stride and loses speed late in the race', () => {
    const r = solo(BALANCED, 2000, RidingPlans.constant(1));
    const mid = r.samples.find((s) => s.progress > 600)!;
    const late = r.samples.filter((s) => s.progress > 1900).at(-1)!;
    expect(late.fatigue).toBeGreaterThan(mid.fatigue + 0.2);
    expect(late.strideLength).toBeLessThan(mid.strideLength - 0.3);
    expect(late.speed).toBeLessThan(mid.speed - 1.5);
  });

  it('stamina never increases and fatigue never decreases over a whole race', () => {
    const r = solo(BALANCED, 3000, RidingPlans.holdThenKick(0.9, 600));
    for (let i = 1; i < r.samples.length; i++) {
      expect(r.samples[i]!.stamina).toBeLessThanOrEqual(r.samples[i - 1]!.stamina);
      expect(r.samples[i]!.fatigue).toBeGreaterThanOrEqual(r.samples[i - 1]!.fatigue);
    }
  });
});

describe('Phase 1: abilities, going and course matter', () => {
  const best = (h: HorseData, d: number, going: Going = 'firm') => {
    let t = Infinity;
    for (const c of [0.88, 0.91, 0.94, 0.97]) for (const k of [200, 600, 1200]) {
      t = Math.min(t, solo(h, d, RidingPlans.holdThenKick(c, k), going).finishTime);
    }
    return t;
  };

  it('distance aptitude emerges: speed type wins short, endurance type wins long', () => {
    const speedType = variant('speedType', { speed: 80, endurance: 40 });
    const stayType = variant('stayType', { speed: 40, endurance: 80 });
    expect(best(speedType, 1200)).toBeLessThan(best(stayType, 1200));
    expect(best(stayType, 3000)).toBeLessThan(best(speedType, 3000) - 0.5);
  });

  it('soft going is slower, and heavy-going aptitude reduces the loss', () => {
    const mudder: HorseData = { ...BALANCED, id: 'mudder', aptitudes: { ...BALANCED.aptitudes, heavyGoing: 100 } };
    const hater: HorseData = { ...BALANCED, id: 'hater', aptitudes: { ...BALANCED.aptitudes, heavyGoing: 0 } };
    const plan = RidingPlans.holdThenKick(0.92, 400);
    const firm = solo(BALANCED, 2000, plan, 'firm').finishTime;
    const soft = solo(BALANCED, 2000, plan, 'soft').finishTime;
    expect(soft).toBeGreaterThan(firm + 1);
    expect(best(mudder, 2000, 'soft')).toBeLessThan(best(hater, 2000, 'soft') - 0.5);
  });

  it('a better ability profile is faster', () => {
    const better = variant('better', { speed: 80, endurance: 80, acceleration: 80, burst: 80 });
    const plan = RidingPlans.holdThenKick(0.92, 400);
    expect(solo(better, 2000, plan).finishTime).toBeLessThan(solo(BALANCED, 2000, plan).finishTime);
  });
});

describe('Phase 1: no abnormal values (randomised sweep, seeded)', () => {
  it('120 random horses × courses × goings × plans stay physically valid', () => {
    const rng = new RandomGenerator('phase1-sweep');
    const goings: Going[] = ['firm', 'good', 'yielding', 'soft'];
    for (let i = 0; i < 120; i++) {
      const r = rng.fork(`h${i}`);
      const ab = () => r.range(0, 100);
      const horse: HorseData = {
        ...BALANCED,
        id: `rand-${i}`,
        abilities: {
          speed: ab(), acceleration: ab(), endurance: ab(), burst: ab(), power: ab(), guts: ab(), handling: ab(),
          balance: ab(), temperament: ab(), pitchAptitude: ab(), strideAptitude: ab(), fatigueResistance: ab(),
        },
        aptitudes: { ...BALANCED.aptitudes, surface: { turf: ab(), dirt: ab() }, heavyGoing: ab() },
      };
      const course = r.chance(0.5) ? TOTO : NISHI;
      const distance = r.pick([1000, 1400, 1800, 2400, 3200]);
      const going = r.pick(goings);
      const day = { condition: r.next(), motivation: r.next() };
      const plan: RidingPlan = () => ({ effort: r.range(0.6, 1), steer: r.range(-1, 1) });
      const rc = new RaceCourse(course, distance, going);
      const phys = new HorsePhysics(horse, day ?? NORMAL_RACE_DAY, rc, CFG);
      const s = phys.createInitialState(r.range(0, course.width));
      let prevStamina = 1;
      let prevFatigue = 0;
      let prevProgress = 0;
      let t = 0;
      const violations: string[] = [];
      const check = (ok: boolean, what: string) => {
        if (!ok && violations.length < 5) violations.push(`${what} @t=${t.toFixed(2)}`);
      };
      while (s.courseProgress < distance) {
        phys.step(s, plan(s, distance - s.courseProgress, t), 1 / 60);
        t += 1 / 60;
        check(s.speed >= 0 && s.speed <= phys.profile.vMax * (1 + 1e-9), `speed ${s.speed}`);
        check(s.stamina <= prevStamina, 'stamina increased');
        check(s.fatigue >= prevFatigue, 'fatigue decreased');
        check(s.courseProgress >= prevProgress, 'progress went backwards');
        check(s.lane >= CFG.railClearance - 1e-9 && s.lane <= course.width - CFG.railClearance + 1e-9, `lane ${s.lane}`);
        check(Math.abs(s.strideLength * s.strideFrequency - s.speed) < 1e-9, 'v != L*f');
        prevStamina = s.stamina;
        prevFatigue = s.fatigue;
        prevProgress = s.courseProgress;
        if (t > 400) throw new Error(`horse ${horse.id} did not finish ${distance} m`);
      }
      expect(violations, `${horse.id} ${course.id} ${distance}m ${going}`).toEqual([]);
    }
  }, 60_000);
});
