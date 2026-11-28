import { describe, expect, it } from 'vitest';
import { DEFAULT_PHYSICS_CONFIG as CFG } from '../../config/PhysicsConfig';
import type { HorseMotorCommand } from '../../core/Types';
import { NORMAL_RACE_DAY } from '../../horse/HorseEntity';
import { FatigueModel } from '../../physics/FatigueModel';
import { GaitModel } from '../../physics/GaitModel';
import { deriveProfile } from '../../physics/HorseProfile';
import { StaminaModel } from '../../physics/StaminaModel';
import { baseTerrain, slopeCostFactor, slopeSpeedFactor, terrainFor } from '../../physics/TerrainModel';
import { TurningModel } from '../../physics/TurningModel';
import { BALANCED, FLAT_OVAL, NISHI, physicsFor, variant } from '../helpers/fixtures';

const P = deriveProfile(BALANCED, NORMAL_RACE_DAY, CFG);
const DT = 1 / 60;

function run(phys: ReturnType<typeof physicsFor>, seconds: number, cmd: HorseMotorCommand, lane = 3) {
  const s = phys.createInitialState(lane);
  for (let i = 0; i < Math.round(seconds / DT); i++) phys.step(s, cmd, DT);
  return s;
}

describe('HorseProfile', () => {
  it('maps abilities to plausible physical quantities', () => {
    expect(P.vMax).toBeGreaterThan(16);
    expect(P.vMax).toBeLessThan(19.5);
    expect(P.criticalSpeed).toBeLessThan(P.vMax - 0.5);
    expect(P.topStrideLength * P.topFrequency).toBeCloseTo(P.vMax, 9);
    const fast = deriveProfile(variant('f', { speed: 100 }), NORMAL_RACE_DAY, CFG);
    expect(fast.vMax).toBeGreaterThan(P.vMax);
    const good = deriveProfile(BALANCED, { condition: 1, motivation: 0.5 }, CFG);
    expect(good.vMax).toBeGreaterThan(P.vMax);
  });
});

describe('GaitModel (v = L × f)', () => {
  const gait = new GaitModel(P, CFG);
  it('holds the identity v = L·f for all speeds and fatigue levels', () => {
    for (const F of [0, 0.3, 0.8]) {
      for (let v = 0.05; v <= gait.topSpeed(F); v += 0.137) {
        const st = gait.strideFor(v, F);
        expect(st.strideLength * st.strideFrequency).toBeCloseTo(v, 9);
      }
    }
    expect(gait.strideFor(0, 0)).toEqual({ gait: 'stand', strideLength: 0, strideFrequency: 0 });
  });

  it('classifies gaits by speed', () => {
    expect(gait.strideFor(1.5, 0).gait).toBe('walk');
    expect(gait.strideFor(4, 0).gait).toBe('trot');
    expect(gait.strideFor(7, 0).gait).toBe('canter');
    expect(gait.strideFor(15, 0).gait).toBe('gallop');
  });

  it('increases both stride and frequency with gallop speed', () => {
    let prev = gait.strideFor(9.01, 0);
    for (let v = 9.5; v < P.vMax; v += 0.5) {
      const st = gait.strideFor(v, 0);
      expect(st.strideLength).toBeGreaterThan(prev.strideLength);
      expect(st.strideFrequency).toBeGreaterThan(prev.strideFrequency);
      prev = st;
    }
    const top = gait.strideFor(P.vMax - 1e-6, 0);
    expect(top.strideLength).toBeGreaterThan(6.5);
    expect(top.strideLength).toBeLessThan(8);
    expect(top.strideFrequency).toBeGreaterThan(2.1);
    expect(top.strideFrequency).toBeLessThan(2.8);
  });

  it('keeps each horse’s running style: stride type has a longer stride at the same speed', () => {
    const strideType = new GaitModel(deriveProfile(variant('s', { strideAptitude: 90, pitchAptitude: 10 }), NORMAL_RACE_DAY, CFG), CFG);
    const pitchType = new GaitModel(deriveProfile(variant('p', { strideAptitude: 10, pitchAptitude: 90 }), NORMAL_RACE_DAY, CFG), CFG);
    for (const v of [12, 14, 16]) {
      const a = strideType.strideFor(v, 0);
      const b = pitchType.strideFor(v, 0);
      expect(a.strideLength).toBeGreaterThan(b.strideLength);
      expect(a.strideFrequency).toBeLessThan(b.strideFrequency);
    }
  });

  it('fatigue shortens the stride at a given speed and lowers top speed', () => {
    expect(gait.topSpeed(0.5)).toBeLessThan(gait.topSpeed(0));
    const fresh = gait.strideFor(15, 0);
    const tired = gait.strideFor(15, 0.6);
    expect(tired.strideLength).toBeLessThan(fresh.strideLength);
    expect(tired.strideFrequency).toBeGreaterThan(fresh.strideFrequency);
  });
});

describe('StaminaModel', () => {
  const sm = new StaminaModel(P, CFG);
  const m = (speed: number, extra: Partial<Parameters<StaminaModel['drainRate']>[0]> = {}) => ({
    speed,
    acceleration: 0,
    costFactor: 1,
    corneringLoad: 0,
    metabolicMultiplier: 1,
    ...extra,
  });

  it('drain is non-negative and rises superlinearly above critical speed', () => {
    let prev = -1;
    for (let v = 0; v <= P.vMax; v += 0.25) {
      const d = sm.drainRate(m(v));
      expect(d).toBeGreaterThanOrEqual(0);
      expect(d).toBeGreaterThanOrEqual(prev);
      prev = d;
    }
    const cs = P.criticalSpeed;
    const d1 = sm.drainRate(m(cs + 1)) - sm.drainRate(m(cs));
    const d2 = sm.drainRate(m(cs + 2)) - sm.drainRate(m(cs + 1));
    expect(d2).toBeGreaterThan(d1);
    // low-load running is cheap
    expect(sm.drainRate(m(cs - 3))).toBeLessThan(sm.drainRate(m(cs + 2)) / 5);
  });

  it('charges acceleration, slope/going cost, cornering and 掛かり multiplier', () => {
    const base = sm.drainRate(m(16));
    expect(sm.drainRate(m(16, { acceleration: 2 }))).toBeGreaterThan(base);
    expect(sm.drainRate(m(16, { costFactor: 1.1 }))).toBeGreaterThan(base);
    expect(sm.drainRate(m(16, { corneringLoad: 1.2 }))).toBeGreaterThan(base);
    expect(sm.drainRate(m(16, { metabolicMultiplier: 1.3 }))).toBeCloseTo(base * 1.3);
    // deceleration does not refund anything
    expect(sm.drainRate(m(16, { acceleration: -2 }))).toBe(base);
  });

  it('never increases stamina and clamps at zero', () => {
    let s = 1;
    for (let i = 0; i < 10000; i++) {
      const next = sm.step(s, m(i % 2 ? 0 : 18), DT);
      expect(next).toBeLessThanOrEqual(s);
      expect(next).toBeGreaterThanOrEqual(0);
      s = next;
    }
    expect(sm.step(0, m(18), DT)).toBe(0);
  });

  it('fades top speed smoothly below the threshold', () => {
    expect(sm.fadeCap(1, 18)).toBe(18);
    expect(sm.fadeCap(CFG.fadeThreshold, 18)).toBe(18);
    const mid = sm.fadeCap(CFG.fadeThreshold / 2, 18);
    const zero = sm.fadeCap(0, 18);
    expect(mid).toBeLessThan(18);
    expect(zero).toBeLessThan(mid);
    expect(zero).toBeCloseTo(P.criticalSpeed * CFG.exhaustedSpeedRatio);
  });
});

describe('FatigueModel', () => {
  it('accumulates monotonically, is bounded, and resistance helps', () => {
    const weak = new FatigueModel(deriveProfile(variant('w', { fatigueResistance: 0 }), NORMAL_RACE_DAY, CFG), CFG);
    const tough = new FatigueModel(deriveProfile(variant('t', { fatigueResistance: 100 }), NORMAL_RACE_DAY, CFG), CFG);
    let fw = 0;
    let ft = 0;
    for (let i = 0; i < 3000; i++) {
      const nw = weak.step(fw, 1.2, 0.2, DT);
      expect(nw).toBeGreaterThanOrEqual(fw);
      fw = nw;
      ft = tough.step(ft, 1.2, 0.2, DT);
    }
    expect(fw).toBeLessThanOrEqual(1);
    expect(ft).toBeLessThan(fw);
    expect(weak.rate(0.8, 1)).toBe(0); // easy running with full reserve does not fatigue
  });

  it('reduces acceleration and balance multipliers', () => {
    const f = new FatigueModel(P, CFG);
    expect(f.accelMultiplier(0.5)).toBeLessThan(f.accelMultiplier(0));
    expect(f.balanceMultiplier(0.5)).toBeLessThan(1);
  });
});

describe('TurningModel', () => {
  const t = new TurningModel(P, CFG);
  it('computes a_lat = v²κ against grip', () => {
    expect(t.evaluate(17, 0, 1, 1)).toEqual({ load: 0, speedCap: Infinity, drift: 0 });
    const r = t.evaluate(16, 1 / 120, 1, 1);
    expect(r.load).toBeCloseTo((16 * 16) / 120 / t.maxLateralAccel(1, 1));
    expect(r.drift).toBe(0);
  });

  it('drifts outward when overloaded; better balance tolerates more', () => {
    const tight = t.evaluate(17, 1 / 50, 1, 1);
    expect(tight.load).toBeGreaterThan(1);
    expect(tight.drift).toBeGreaterThan(0);
    const agile = new TurningModel(deriveProfile(variant('b', { balance: 100 }), NORMAL_RACE_DAY, CFG), CFG);
    expect(agile.evaluate(17, 1 / 50, 1, 1).load).toBeLessThan(tight.load);
    expect(t.evaluate(17, 1 / 50, 0.7, 1).load).toBeGreaterThan(tight.load);
  });
});

describe('TerrainModel', () => {
  it('orders turf goings and makes dirt slower than firm turf', () => {
    const s = (['firm', 'good', 'yielding', 'soft'] as const).map((g) => baseTerrain('turf', g).speed);
    expect(s).toEqual([...s].sort((a, b) => b - a));
    expect(baseTerrain('dirt', 'firm').speed).toBeLessThan(baseTerrain('turf', 'firm').speed);
  });

  it('heavy-going aptitude and power soften the soft-going penalty', () => {
    const mud = deriveProfile(variant('m', { power: 90 }, { ...BALANCED, aptitudes: { ...BALANCED.aptitudes, heavyGoing: 100 } }), NORMAL_RACE_DAY, CFG);
    const dry = deriveProfile(variant('d', { power: 10 }, { ...BALANCED, aptitudes: { ...BALANCED.aptitudes, heavyGoing: 0 } }), NORMAL_RACE_DAY, CFG);
    expect(terrainFor('turf', 'soft', mud).speed).toBeGreaterThan(terrainFor('turf', 'soft', dry).speed);
    expect(terrainFor('turf', 'soft', mud).cost).toBeLessThan(terrainFor('turf', 'soft', dry).cost);
  });

  it('uphill slows and costs more; downhill saves a little but never below 0.6', () => {
    expect(slopeSpeedFactor(0.02, P, CFG)).toBeLessThan(1);
    expect(slopeSpeedFactor(-0.02, P, CFG)).toBe(1);
    expect(slopeCostFactor(0.02, P, CFG)).toBeGreaterThan(1);
    expect(slopeCostFactor(-0.02, P, CFG)).toBeLessThan(1);
    expect(slopeCostFactor(-1, P, CFG)).toBe(0.6);
  });
});

describe('HorsePhysics', () => {
  it('accelerates from a standstill to near top speed in a realistic time', () => {
    const phys = physicsFor();
    const s = phys.createInitialState(3);
    let t = 0;
    while (s.speed < 0.95 * phys.profile.vMax && t < 20) {
      phys.step(s, { effort: 1, steer: 0 }, DT);
      t += DT;
    }
    expect(t).toBeGreaterThan(4);
    expect(t).toBeLessThan(12);
    expect(s.gait).toBe('gallop');
  });

  it('never exceeds top speed and keeps v = L·f in the integrated state', () => {
    const phys = physicsFor();
    const s = phys.createInitialState(3);
    for (let i = 0; i < 60 * 60; i++) {
      phys.step(s, { effort: 1, steer: 0 }, DT);
      expect(s.speed).toBeLessThanOrEqual(phys.profile.vMax * (1 + 1e-9));
      expect(s.strideLength * s.strideFrequency).toBeCloseTo(s.speed, 9);
    }
  });

  it('restraining slows the horse with bounded deceleration', () => {
    const phys = physicsFor();
    const s = run(phys, 15, { effort: 1, steer: 0 });
    const v0 = s.speed;
    phys.step(s, { effort: 0.5, steer: 0 }, DT);
    expect(v0 - s.speed).toBeLessThanOrEqual(CFG.maxDeceleration * DT + 1e-9);
    for (let i = 0; i < 600; i++) phys.step(s, { effort: 0.5, steer: 0 }, DT);
    expect(s.speed).toBeLessThan(v0 * 0.6);
  });

  it('sanitises bad commands and rejects bad dt', () => {
    const phys = physicsFor();
    const s = phys.createInitialState(3);
    phys.step(s, { effort: NaN, steer: Infinity }, DT);
    phys.step(s, { effort: 5, steer: -5 }, DT);
    expect(Number.isFinite(s.speed)).toBe(true);
    expect(() => phys.step(s, { effort: 1, steer: 0 }, 0)).toThrow();
  });

  it('steering moves the horse laterally and the rails contain it', () => {
    const phys = physicsFor();
    const out = run(phys, 30, { effort: 0.9, steer: 1 }, 5);
    expect(out.lane).toBeCloseTo(FLAT_OVAL.width - CFG.railClearance, 6);
    const inn = run(phys, 30, { effort: 0.9, steer: -1 }, 5);
    expect(inn.lane).toBeCloseTo(CFG.railClearance, 6);
  });

  it('on a curve, the inside lane gains ground over the outside at equal speed', () => {
    // Start each horse on the first bend at the same speed and hold the lane.
    const physIn = physicsFor();
    const physOut = physicsFor();
    const curveStartProgress = 1000 + 1010; // past the start straight & first loop segment
    const a = physIn.createInitialState(1, curveStartProgress);
    const b = physOut.createInitialState(15, curveStartProgress);
    a.speed = b.speed = 15;
    a.raceState = b.raceState = 'running';
    for (let i = 0; i < 60 * 10; i++) {
      physIn.step(a, { effort: 15 / physIn.profile.vMax, steer: 0 }, DT);
      physOut.step(b, { effort: 15 / physOut.profile.vMax, steer: 0 }, DT);
    }
    // Both travel the same path length; progress along the rail scales by R/(R+d).
    expect(Math.abs(a.distanceTravelled - b.distanceTravelled)).toBeLessThan(0.01);
    const D = a.distanceTravelled;
    const expectedGain = D * (150 / 151 - 150 / 165);
    expect(a.courseProgress - b.courseProgress).toBeCloseTo(expectedGain, 0);
    expect(expectedGain).toBeGreaterThan(12);
  });

  it('a too-fast entry into a tight bend drifts the horse wide', () => {
    const tight = { ...NISHI, id: 'tight', segments: [
      { type: 'straight' as const, length: 300 },
      { type: 'curve' as const, radius: 40, angleDeg: 180 },
      { type: 'straight' as const, length: 300 },
      { type: 'curve' as const, radius: 40, angleDeg: 180 },
    ], finishLine: 250 };
    const phys = physicsFor(variant('clumsy', { balance: 0 }), tight, 'firm', 2000);
    const s = phys.createInitialState(2);
    let maxLoad = 0;
    let maxLane = 0;
    for (let i = 0; i < 60 * 40; i++) {
      phys.step(s, { effort: 1, steer: 0 }, DT);
      maxLoad = Math.max(maxLoad, s.corneringLoad);
      maxLane = Math.max(maxLane, s.lane);
    }
    expect(maxLoad).toBeGreaterThan(1);
    expect(maxLane).toBeGreaterThan(3);
  });

  it('uphill and soft going reduce speed at equal effort', () => {
    const hill = { ...FLAT_OVAL, id: 'hill', elevation: [{ s: 0, h: 0 }, { s: 990, h: 40 }, { s: 2900, h: 0 }] };
    const flat = run(physicsFor(), 20, { effort: 0.95, steer: 0 });
    const up = run(physicsFor(BALANCED, hill, 'firm', 900), 20, { effort: 0.95, steer: 0 });
    const soft = run(physicsFor(BALANCED, FLAT_OVAL, 'soft'), 20, { effort: 0.95, steer: 0 });
    expect(up.speed).toBeLessThan(flat.speed);
    expect(soft.speed).toBeLessThan(flat.speed);
  });

  it('world position is derived from (progress, lane) and velocity matches speed', () => {
    const phys = physicsFor();
    const s = run(phys, 12, { effort: 0.9, steer: 0 });
    const pose = phys.course.worldPose(s.courseProgress, s.lane);
    expect(s.position).toEqual(pose.position);
    const vh = Math.hypot(s.velocity.x, s.velocity.z);
    expect(vh).toBeGreaterThan(s.speed * 0.95);
    expect(vh).toBeLessThan(s.speed * 1.05);
  });
});

describe('surfaces and going (Phase 9-6)', () => {
  it('洋芝 (札幌・函館) is slower and more tiring than 野芝; power loses less on it', () => {
    const p = { turfN: 1, dirtN: 1, heavyGoingN: 0.5, powerN: 0.5 } as unknown as Parameters<typeof terrainFor>[2];
    const strong = { ...p, powerN: 1 } as typeof p;
    const no = terrainFor('turf', 'firm', p, 'noshiba');
    const yo = terrainFor('turf', 'firm', p, 'yoshiba');
    expect(yo.speed).toBeLessThan(no.speed);
    expect(yo.cost).toBeGreaterThan(no.cost);
    expect(terrainFor('turf', 'firm', strong, 'yoshiba').speed / terrainFor('turf', 'firm', strong, 'noshiba').speed).toBeGreaterThan(yo.speed / no.speed);
    // grass does not touch dirt
    expect(terrainFor('dirt', 'firm', p, 'yoshiba')).toEqual(terrainFor('dirt', 'firm', p, 'noshiba'));
  });

  it('JRA sand dirt gets a little faster as it gets wetter; turf gets slower', () => {
    const d = (['firm', 'good', 'yielding', 'soft'] as const).map((g) => baseTerrain('dirt', g).speed);
    const t = (['firm', 'good', 'yielding', 'soft'] as const).map((g) => baseTerrain('turf', g).speed);
    for (let i = 1; i < 4; i++) {
      expect(d[i]!).toBeGreaterThanOrEqual(d[i - 1]!);
      expect(t[i]!).toBeLessThan(t[i - 1]!);
    }
    expect(baseTerrain('dirt', 'soft').speed).toBeLessThan(baseTerrain('turf', 'soft').speed + 0.01); // still not faster than wet turf
  });
});
