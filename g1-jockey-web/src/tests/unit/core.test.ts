import { DEFAULT_PERFORMANCE_CONFIG } from '../../config/PerformanceConfig';
import { describe, expect, it, vi } from 'vitest';
import { EventBus } from '../../core/EventBus';
import { FixedTimeStep } from '../../core/FixedTimeStep';
import { GameClock } from '../../core/GameClock';
import { GameEngine } from '../../core/GameEngine';
import { createGameConfig } from '../../core/GameConfig';
import { RandomGenerator } from '../../core/RandomGenerator';

describe('RandomGenerator', () => {
  it('is deterministic for the same seed', () => {
    const a = new RandomGenerator(42);
    const b = new RandomGenerator(42);
    const xs = Array.from({ length: 100 }, () => a.next());
    const ys = Array.from({ length: 100 }, () => b.next());
    expect(xs).toEqual(ys);
  });

  it('differs between seeds and accepts string seeds', () => {
    expect(new RandomGenerator(1).next()).not.toBe(new RandomGenerator(2).next());
    expect(new RandomGenerator('race-1').next()).toBe(new RandomGenerator('race-1').next());
  });

  it('forks reproducible, independent streams', () => {
    const root = new RandomGenerator(7);
    const f1 = root.fork('horse-1');
    const f1b = new RandomGenerator(7).fork('horse-1');
    const f2 = root.fork('horse-2');
    const s1 = [f1.next(), f1.next()];
    expect([f1b.next(), f1b.next()]).toEqual(s1);
    expect(f2.next()).not.toBe(s1[0]);
  });

  it('keeps values in range and restores state', () => {
    const r = new RandomGenerator(3);
    for (let i = 0; i < 1000; i++) {
      const v = r.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
      const k = r.int(2, 5);
      expect(k).toBeGreaterThanOrEqual(2);
      expect(k).toBeLessThanOrEqual(5);
    }
    const st = r.getState();
    const next = [r.next(), r.next()];
    r.setState(st);
    expect([r.next(), r.next()]).toEqual(next);
  });

  it('produces a roughly standard gaussian', () => {
    const r = new RandomGenerator(11);
    const n = 20000;
    let sum = 0;
    let sq = 0;
    for (let i = 0; i < n; i++) {
      const g = r.gaussian();
      sum += g;
      sq += g * g;
    }
    const mean = sum / n;
    expect(Math.abs(mean)).toBeLessThan(0.03);
    expect(Math.abs(sq / n - mean * mean - 1)).toBeLessThan(0.05);
  });

  it('pick throws on empty input', () => {
    expect(() => new RandomGenerator(1).pick([])).toThrow();
  });
});

describe('EventBus', () => {
  type E = { a: number; b: string };
  it('delivers, unsubscribes and supports once', () => {
    const bus = new EventBus<E>();
    const got: number[] = [];
    const off = bus.on('a', (v) => got.push(v));
    bus.once('a', (v) => got.push(v * 10));
    bus.emit('a', 1);
    bus.emit('a', 2);
    off();
    bus.emit('a', 3);
    expect(got).toEqual([1, 10, 2]);
    expect(bus.listenerCount('a')).toBe(0);
  });

  it('does not swallow listener errors, but still runs the other listeners', () => {
    const bus = new EventBus<E>();
    const after = vi.fn();
    bus.on('b', () => {
      throw new Error('boom');
    });
    bus.on('b', after);
    expect(() => bus.emit('b', 'x')).toThrow(AggregateError);
    expect(after).toHaveBeenCalledOnce();
  });
});

describe('FixedTimeStep', () => {
  it('runs exactly one step per 1/60 s frame', () => {
    const fts = new FixedTimeStep(60);
    let steps = 0;
    for (let i = 0; i < 600; i++) steps += fts.advance(1 / 60, () => {}).steps;
    expect(steps).toBe(600);
  });

  it('catches up on slow frames and accumulates fast frames', () => {
    const fts = new FixedTimeStep(60);
    expect(fts.advance(3 / 60, () => {}).steps).toBe(3);
    let total = 0;
    for (let i = 0; i < 144; i++) total += fts.advance(1 / 144, () => {}).steps;
    expect(total).toBe(60);
  });

  it('caps steps per frame and drops excess time', () => {
    const fts = new FixedTimeStep(60, 5);
    const r = fts.advance(1.0, () => {});
    expect(r.steps).toBe(5);
    expect(r.droppedTime).toBeGreaterThan(0.8);
    expect(r.alpha).toBeGreaterThanOrEqual(0);
    expect(r.alpha).toBeLessThan(1);
    // next normal frame is not affected by the backlog
    expect(fts.advance(1 / 60, () => {}).steps).toBe(1);
  });

  it('passes a constant dt and reports interpolation alpha', () => {
    const fts = new FixedTimeStep(50);
    const dts: number[] = [];
    const r = fts.advance(0.05, (dt) => dts.push(dt));
    expect(dts).toEqual([0.02, 0.02]);
    expect(r.alpha).toBeCloseTo(0.5, 6);
  });

  it('rejects invalid input', () => {
    expect(() => new FixedTimeStep(0)).toThrow();
    expect(() => new FixedTimeStep(60).advance(-1, () => {})).toThrow();
    expect(() => new FixedTimeStep(60).advance(NaN, () => {})).toThrow();
  });
});

describe('GameClock', () => {
  it('uses the injected time source, scales and pauses', () => {
    let now = 0;
    const clock = new GameClock(() => now);
    expect(clock.tick()).toBe(0);
    now = 100;
    expect(clock.tick()).toBeCloseTo(0.1);
    clock.timeScale = 2;
    now = 200;
    expect(clock.tick()).toBeCloseTo(0.2);
    clock.pause();
    now = 1000;
    expect(clock.tick()).toBe(0);
    clock.resume();
    expect(clock.tick()).toBe(0);
    now = 1050;
    expect(clock.tick()).toBeCloseTo(0.1);
  });
});

describe('GameEngine', () => {
  it('steps systems at simulationHz and AI at aiHz', () => {
    const engine = new GameEngine();
    let sim = 0;
    let ai = 0;
    const aiTicks: number[] = [];
    engine.addSystem({
      simStep: () => sim++,
      aiStep: (dt, tick) => {
        ai++;
        aiTicks.push(tick);
        expect(dt).toBeCloseTo(1 / 15);
      },
    });
    engine.runTicks(60);
    expect(sim).toBe(60);
    expect(ai).toBe(15);
    expect(aiTicks.slice(0, 3)).toEqual([0, 4, 8]);
  });

  it('renders once per frame with alpha and never more sim steps than the cap', () => {
    const engine = new GameEngine();
    const alphas: number[] = [];
    let sim = 0;
    engine.addSystem({ simStep: () => sim++ });
    engine.addRenderer({ render: (a) => alphas.push(a) });
    engine.frame(1 / 120);
    engine.frame(1 / 120);
    engine.frame(5);
    expect(alphas).toHaveLength(3);
    // 5 s would be 300 ticks: only the configured cap runs, the rest is dropped
    expect(sim).toBe(1 + DEFAULT_PERFORMANCE_CONFIG.maxSimStepsPerFrame);
    expect(DEFAULT_PERFORMANCE_CONFIG.maxSimStepsPerFrame).toBeLessThan(300);
  });

  it('validates config', () => {
    expect(() => createGameConfig({ performance: { simulationHz: 60, aiHz: 7, hudHz: 10, maxSimStepsPerFrame: 8 } })).toThrow();
  });
});
