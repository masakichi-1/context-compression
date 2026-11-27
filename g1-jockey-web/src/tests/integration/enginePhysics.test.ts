import { describe, expect, it } from 'vitest';
import { GameEngine } from '../../core/GameEngine';
import type { HorseRaceState } from '../../core/Types';
import { BALANCED, physicsFor } from '../helpers/fixtures';

/** Drives HorsePhysics through the GameEngine fixed-step loop at a given render frame rate. */
function simulateAtFrameRate(fps: number, seconds: number): { state: HorseRaceState; ticks: number } {
  const engine = new GameEngine();
  const phys = physicsFor(BALANCED);
  const state = phys.createInitialState(3);
  let effort = 0.9;
  engine.addSystem({
    aiStep: (_dt, tick) => {
      // A decision layer at aiHz: push after 20 s.
      effort = tick >= 20 * 60 ? 1 : 0.9;
    },
    simStep: (dt) => phys.step(state, { effort, steer: 0 }, dt),
  });
  const frames = Math.round(seconds * fps);
  for (let i = 0; i < frames; i++) engine.frame(1 / fps);
  return { state, ticks: engine.tick };
}

describe('GameEngine × HorsePhysics', () => {
  it('produces identical simulation regardless of render frame rate', () => {
    const a = simulateAtFrameRate(30, 40);
    const b = simulateAtFrameRate(60, 40);
    const c = simulateAtFrameRate(144, 40);
    expect(a.ticks).toBe(b.ticks);
    expect(c.ticks).toBe(b.ticks);
    expect(a.state).toEqual(b.state);
    expect(c.state).toEqual(b.state);
  });

  it('renderers only read state (state is identical with and without a renderer)', () => {
    const engine = new GameEngine();
    const phys = physicsFor();
    const s = phys.createInitialState(3);
    const seen: number[] = [];
    engine.addSystem({ simStep: (dt) => phys.step(s, { effort: 0.9, steer: 0 }, dt) });
    engine.addRenderer({ render: () => seen.push(s.speed) });
    for (let i = 0; i < 600; i++) engine.frame(1 / 60);
    const ref = simulateAtFrameRate(60, 10);
    expect(seen.length).toBe(600);
    // reference uses effort 0.9 for t < 20 s, same as here
    expect(s).toEqual(ref.state);
  });
});
