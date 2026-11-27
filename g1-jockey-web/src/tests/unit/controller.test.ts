import { describe, expect, it } from 'vitest';
import { DEFAULT_RIDING_CONFIG as RC } from '../../config/RidingConfig';
import { BalanceController } from '../../controller/BalanceController';
import { InputMapper } from '../../controller/InputMapper';
import { PlayerController } from '../../controller/PlayerController';
import { ReinsController } from '../../controller/ReinsController';
import { RhythmController } from '../../controller/RhythmController';
import { WhipController } from '../../controller/WhipController';
import { RandomGenerator } from '../../core/RandomGenerator';
import { NEUTRAL_RIDER_INPUT, SOLO_RACE_CONTEXT, type RiderInput } from '../../core/Types';
import { HandFeelSensor, handFeelLabel } from '../../horse/HandFeel';
import { HorseMind, composureLabel } from '../../horse/HorseTemperament';
import { BALANCED, NISHI, ROOKIE, VETERAN, physicsFor, variant } from '../helpers/fixtures';

const DT = 1 / 60;
const mindInputs = (over: Partial<Parameters<HorseMind['update']>[1]> = {}) => ({
  ctx: SOLO_RACE_CONTEXT(100),
  speedOverCS: 1.1,
  remainingFraction: 0.5,
  push: 0,
  gentle: 0,
  harsh: 0,
  restraintSkillN: 0.5,
  resent: 0,
  refocus: 0,
  ...over,
});

describe('ReinsController', () => {
  it('treats steady moderate tension as gentle and a hard pull as harsh', () => {
    const r = new ReinsController(RC);
    let out = r.update(0.5, DT);
    for (let i = 0; i < 120; i++) out = r.update(0.5, DT);
    expect(out.harsh).toBeCloseTo(0, 3);
    expect(out.gentle).toBeCloseTo(0.5, 2);
    const h = new ReinsController(RC);
    for (let i = 0; i < 120; i++) out = h.update(1, DT);
    expect(out.harsh).toBe(1);
    expect(out.gentle).toBe(0);
  });

  it('detects jerky hands', () => {
    const r = new ReinsController(RC);
    let out = r.update(0.4, DT);
    for (let i = 0; i < 240; i++) out = r.update(0.4 + 0.3 * Math.sign(Math.sin(i / 5)), DT);
    expect(out.harsh).toBeGreaterThan(0.5);
  });
});

describe('RhythmController', () => {
  it('scores strokes by stride phase', () => {
    expect(RhythmController.strokeQuality(0)).toBe(1);
    expect(RhythmController.strokeQuality(0.5)).toBeCloseTo(0);
    expect(RhythmController.strokeQuality(0.9)).toBeGreaterThan(0.8);
  });

  const strokeRun = (target: number, f = 2.3) => {
    const r = new RhythmController(RC, 0.5);
    let prev = r.phase;
    for (let i = 0; i < 600; i++) {
      const crossed = prev < target && r.phase >= target;
      prev = r.phase;
      r.update(DT, f, crossed);
    }
    return r;
  };

  it('on-beat strokes raise sync above the automatic level; off-beat strokes lower it', () => {
    const good = strokeRun(0.02);
    const bad = strokeRun(0.5);
    expect(good.sync).toBeGreaterThan(good.autoSync + 0.2);
    expect(bad.sync).toBeLessThan(0.2);
    expect(good.pushEfficiency).toBeGreaterThan(bad.pushEfficiency);
    expect(good.metabolicDelta(1)).toBeLessThan(0);
    expect(bad.metabolicDelta(1)).toBeGreaterThan(0);
  });

  it('mashing (several strokes per stride) is penalised', () => {
    const r = new RhythmController(RC, 0.5);
    for (let i = 0; i < 600; i++) r.update(DT, 2.3, i % 3 === 0);
    expect(r.sync).toBeLessThan(0.45);
  });

  it('returns to the skill-based automatic level when the rider stops timing', () => {
    const r = strokeRun(0.5);
    for (let i = 0; i < 600; i++) r.update(DT, 2.3, false);
    expect(r.sync).toBeCloseTo(r.autoSync, 2);
    expect(new RhythmController(RC, 1).autoSync).toBeGreaterThan(new RhythmController(RC, 0).autoSync);
  });

  it('phase follows the current stride frequency', () => {
    const r = new RhythmController(RC, 0.5);
    for (let i = 0; i < 30; i++) r.update(DT, 2, false);
    // 0.5 s × 2 Hz = exactly one stride: back at phase 0 (compare on the circle)
    expect(Math.min(r.phase, 1 - r.phase)).toBeLessThan(1e-9);
  });
});

describe('WhipController', () => {
  const ctx = { whipSkillN: 0.5, responseN: 0.6, temperamentN: 0.5, stamina: 0.5 };
  it('gives a decaying boost with diminishing returns', () => {
    const w = new WhipController(RC, 'left');
    w.update(DT, { whip: 'right', showWhip: false }, ctx);
    const first = w.boost;
    expect(first).toBeGreaterThan(0.1);
    for (let i = 0; i < 120; i++) w.update(DT, { whip: null, showWhip: false }, ctx);
    expect(w.boost).toBeLessThan(first * 0.35);
    const before = w.boost;
    w.update(DT, { whip: 'right', showWhip: false }, ctx);
    expect(w.boost - before).toBeLessThan(first);
  });

  it('a spent horse barely responds', () => {
    const a = new WhipController(RC, 'left');
    const b = new WhipController(RC, 'left');
    a.update(DT, { whip: 'right', showWhip: false }, ctx);
    b.update(DT, { whip: 'right', showWhip: false }, { ...ctx, stamina: 0 });
    expect(b.boost).toBeLessThan(a.boost * 0.4);
  });

  it('upsets a hot horse once habituated, and the horse moves away from the whip', () => {
    const w = new WhipController(RC, 'left');
    let resent = 0;
    for (let i = 0; i < 8; i++) resent += w.update(DT, { whip: 'right', showWhip: false }, { ...ctx, temperamentN: 1 }).resent;
    expect(resent).toBeGreaterThan(0);
    expect(w.swerve).toBeLessThan(0); // right-hand whip on a left-handed course: towards the rail
    const r = new WhipController(RC, 'right');
    r.update(DT, { whip: 'right', showWhip: false }, ctx);
    expect(r.swerve).toBeGreaterThan(0); // on a right-handed course, left is the outside
  });

  it('見せムチ refocuses with a small boost and little habituation', () => {
    const w = new WhipController(RC, 'left');
    const ev = w.update(DT, { whip: null, showWhip: true }, ctx);
    expect(ev.refocus).toBeGreaterThan(0);
    expect(w.boost).toBeLessThan(RC.whipBoost * 0.5);
    expect(w.habituation).toBeLessThan(RC.whipHabituation);
  });
});

describe('BalanceController', () => {
  it('crouch saves drag at speed and transmits pushes; sitting up grips better', () => {
    const b = new BalanceController(RC, 0.5);
    const low = b.update(1, 1);
    const up = b.update(-1, 1);
    expect(low.metabolicDelta).toBeLessThan(up.metabolicDelta);
    expect(low.pushFactor).toBeGreaterThan(up.pushFactor);
    expect(up.gripMultiplier).toBeGreaterThan(low.gripMultiplier);
    expect(new BalanceController(RC, 0).update(0, 1).metabolicDelta).toBeGreaterThan(new BalanceController(RC, 1).update(0, 1).metabolicDelta);
  });
});

describe('HorseMind (折り合い・掛かり・ソラ)', () => {
  const run = (horse = BALANCED, over: Partial<Parameters<HorseMind['update']>[1]> = {}, seconds = 30) => {
    const m = new HorseMind(horse, RC);
    for (let i = 0; i < seconds * 60; i++) m.update(DT, mindInputs(over));
    return m;
  };

  it('a hot horse gets keen when allowed to run; gentle restraint settles it', () => {
    const hot = variant('hot', { temperament: 95 });
    const loose = run(hot, { ctx: SOLO_RACE_CONTEXT(0), speedOverCS: 1.25 }, 20);
    const settled = run(hot, { ctx: SOLO_RACE_CONTEXT(0), speedOverCS: 1.25, gentle: 0.6, restraintSkillN: 0.9 }, 20);
    expect(loose.kakari).toBeGreaterThan(0.6);
    expect(settled.kakari).toBeLessThan(loose.kakari - 0.2);
  });

  it('a harsh pull makes a hot horse fight', () => {
    const hot = variant('hot', { temperament: 95 });
    const harsh = run(hot, { harsh: 1 });
    const none = run(hot);
    expect(harsh.kakari).toBeGreaterThan(none.kakari + 0.3);
  });

  it('a calm horse stays settled on a loose rein at a comfortable pace', () => {
    expect(run(variant('calm', { temperament: 10 }), { speedOverCS: 1.1 }, 60).kakari).toBeLessThan(0.15);
  });

  it('a keen horse wants more effort', () => {
    const m = new HorseMind(BALANCED, RC);
    const e0 = m.ownEffort();
    m.kakari = 0.9;
    expect(m.ownEffort()).toBeGreaterThan(e0);
  });

  it('idles in front with nothing near, refocuses when a rival closes', () => {
    const idler = { ...BALANCED, quirks: { idling: 100, whipResponse: 50 } };
    const lead = (gap: number) => ({ ctx: { elapsed: 100, isLeading: true, gapBehind: gap, pacePressure: 0 } });
    const m = run(idler, lead(15), 10);
    expect(m.focus).toBeLessThan(0.3);
    for (let i = 0; i < 120; i++) m.update(DT, mindInputs(lead(1)));
    expect(m.focus).toBeGreaterThan(0.9);
    const honest = run({ ...BALANCED, quirks: { idling: 0, whipResponse: 50 } }, lead(15), 10);
    expect(honest.focus).toBe(1);
  });

  it('maps 掛かり to the six 折り合い labels', () => {
    expect([0.05, 0.2, 0.4, 0.5, 0.7, 0.9].map(composureLabel)).toEqual(['非常に良好', '良好', '普通', 'やや掛かり気味', '掛かり', '制御困難']);
  });
});

describe('HandFeel (手応え)', () => {
  const base = { stamina: 0.6, fatigue: 0.1, kakari: 0.1, readiness: 0.8, condition: 0.5, compatibility: 1 };
  it('is not just stamina: 掛かり, fatigue and responsiveness change it at equal stamina', () => {
    const v = HandFeelSensor.evaluate(base);
    expect(HandFeelSensor.evaluate({ ...base, kakari: 0.9 })).toBeLessThan(v - 0.1);
    expect(HandFeelSensor.evaluate({ ...base, fatigue: 0.8 })).toBeLessThan(v - 0.08);
    expect(HandFeelSensor.evaluate({ ...base, readiness: 0 })).toBeLessThan(v - 0.05);
    expect(HandFeelSensor.evaluate({ ...base, stamina: 0.1 })).toBeLessThan(v - 0.2);
  });

  it('a skilled rider perceives it more accurately', () => {
    const err = (perceptionN: number) => {
      const s = new HandFeelSensor(RC, perceptionN, new RandomGenerator('feel'));
      let e = 0;
      for (let i = 0; i < 6000; i++) e += Math.abs(s.update(DT, base) - s.trueValue);
      return e / 6000;
    };
    expect(err(0.9)).toBeLessThan(err(0.2) * 0.3);
  });

  it('has labels', () => {
    expect([0.9, 0.7, 0.55, 0.4, 0.25, 0.1].map(handFeelLabel)).toEqual(['抜群', '十分', '普通', 'やや苦しい', '苦しい', '一杯']);
  });
});

describe('PlayerController', () => {
  const make = (horse = BALANCED, jockey = VETERAN, course = undefined as typeof NISHI | undefined) => {
    const phys = course ? physicsFor(horse, course) : physicsFor(horse);
    const state = phys.createInitialState(3);
    const ctrl = new PlayerController(horse, jockey, phys, new RandomGenerator(1));
    return { phys, state, ctrl };
  };
  const ride = (m: ReturnType<typeof make>, input: Partial<RiderInput>, seconds: number) => {
    let cmd = m.ctrl.command(m.state, { ...NEUTRAL_RIDER_INPUT, ...input }, SOLO_RACE_CONTEXT(0), 1, DT);
    for (let i = 0; i < seconds * 60; i++) {
      cmd = m.ctrl.command(m.state, { ...NEUTRAL_RIDER_INPUT, ...input }, SOLO_RACE_CONTEXT(i * DT), 0.8, DT);
      const d = m.phys.step(m.state, cmd, DT);
      m.ctrl.observe(m.state, d, DT);
    }
    return cmd;
  };

  it('restraining lowers effort, pushing raises it to near 1', () => {
    const held = ride(make(), { restrain: 0.6 }, 5);
    const free = ride(make(), {}, 5);
    const pushed = ride(make(), { push: 1, posture: 1 }, 5);
    expect(held.effort).toBeLessThan(free.effort);
    expect(pushed.effort).toBeGreaterThan(0.97);
  });

  it('a keen horse is harder to hold, and 掛かり costs stamina', () => {
    const m = make(variant('hot', { temperament: 100 }), ROOKIE);
    m.ctrl.mind.kakari = 0.9;
    const keen = m.ctrl.command(m.state, { ...NEUTRAL_RIDER_INPUT, restrain: 0.6 }, SOLO_RACE_CONTEXT(5), 0.9, DT);
    const n = make(variant('hot', { temperament: 100 }), ROOKIE);
    n.ctrl.mind.kakari = 0.05;
    const calm = n.ctrl.command(n.state, { ...NEUTRAL_RIDER_INPUT, restrain: 0.6 }, SOLO_RACE_CONTEXT(5), 0.9, DT);
    expect(keen.effort).toBeGreaterThan(calm.effort + 0.05);
    expect(keen.metabolicMultiplier!).toBeGreaterThan(calm.metabolicMultiplier! + 0.2);
  });

  it('publishes composure / handFeel / focus into the race state', () => {
    const m = make();
    ride(m, { restrain: 0.3 }, 3);
    expect(m.state.composure).toBeCloseTo(m.ctrl.mind.composure);
    expect(m.state.handFeel).toBeGreaterThan(0);
    expect(m.state.handFeel).toBeLessThanOrEqual(1);
  });

  it('モタれ: an uncorrected horse drifts; rein correction holds the line', () => {
    const hanger = { ...variant('hang', { handling: 60 }), lateralBias: 0.9 };
    const loose = make(hanger);
    ride(loose, {}, 20);
    expect(loose.state.lane).toBeGreaterThan(8);
    const held = make(hanger);
    for (let i = 0; i < 20 * 60; i++) {
      const fb = held.ctrl.feedback(held.state);
      const cmd = held.ctrl.command(held.state, { ...NEUTRAL_RIDER_INPUT, rein: -fb.hang * 1.6 }, SOLO_RACE_CONTEXT(i * DT), 0.8, DT);
      held.ctrl.observe(held.state, held.phys.step(held.state, cmd, DT), DT);
    }
    expect(held.state.lane).toBeLessThan(5);
  });

  it('sanitises garbage input', () => {
    const m = make();
    const cmd = m.ctrl.command(m.state, { restrain: NaN, push: 9, pushStroke: true, whip: 'up' as never, showWhip: false, rein: -Infinity, posture: 3 }, SOLO_RACE_CONTEXT(0), 1, DT);
    expect(Number.isFinite(cmd.effort)).toBe(true);
    expect(cmd.effort).toBeLessThanOrEqual(1);
    expect(m.ctrl.whip.strikes).toBe(0);
  });
});

describe('InputMapper', () => {
  it('ramps held 抑え smoothly and edge-triggers strokes and whips', () => {
    const im = new InputMapper();
    expect(im.keyDown('ArrowDown')).toBe(true);
    expect(im.keyDown('KeyZ')).toBe(false);
    const first = im.sample(DT);
    expect(first.restrain).toBeGreaterThan(0);
    expect(first.restrain).toBeLessThan(0.05);
    let last = first;
    for (let i = 0; i < 120; i++) last = im.sample(DT);
    expect(last.restrain).toBeCloseTo(im.restrainHoldLevel);
    im.keyDown('Space');
    im.keyDown('KeyE');
    const a = im.sample(DT);
    expect(a.pushStroke).toBe(true);
    expect(a.whip).toBe('right');
    const b = im.sample(DT); // keys still held: no repeat
    expect(b.pushStroke).toBe(false);
    expect(b.whip).toBeNull();
    im.keyUp('Space');
    im.keyDown('Space');
    expect(im.sample(DT).pushStroke).toBe(true);
  });

  it('maps reins and posture, and releases everything', () => {
    const im = new InputMapper();
    im.press('reinIn');
    im.press('crouch');
    const s = im.sample(DT);
    expect(s.rein).toBe(-1);
    expect(s.posture).toBe(1);
    im.releaseAll();
    const t = im.sample(DT);
    expect(t.rein).toBe(0);
    expect(t.posture).toBe(0);
  });
});
