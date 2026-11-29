import { describe, expect, it } from 'vitest';
import { LeadLegModel } from '../../physics/LeadLegModel';

const run = (m: LeadLegModel, secs: number, curv: number, speed = 16, dt = 0.05) => {
  let loss = 0;
  for (let t = 0; t < secs; t += dt) loss += 1 - m.update(dt, curv, speed);
  return loss * dt;
};

describe('手前 / 手前替え (Phase 10-E)', () => {
  it('takes the inside leg in a bend, changes on the straight after a few seconds, and back for the next bend', () => {
    const m = new LeadLegModel('left', 0.5);
    run(m, 3, 0.005);
    expect(m.lead).toBe('left');
    run(m, 2, 0);
    expect(m.lead).toBe('left'); // not yet: it rests the leg only after a few seconds on the straight
    run(m, 3, 0);
    expect(m.lead).toBe('right');
    run(m, 3, 0.005);
    expect(m.lead).toBe('left');
  });

  it('a balanced, handy horse changes faster and loses less grip than a clumsy one', () => {
    const lossOf = (agility: number) => {
      const m = new LeadLegModel('left', agility);
      run(m, 10, 0); // on the straight: now on the right leg
      return run(m, 4, 0.005);
    };
    expect(lossOf(0.9)).toBeLessThan(lossOf(0.1));
  });

  it('does nothing at a walk, and grip is never lost on a straight', () => {
    const m = new LeadLegModel('right', 0.5);
    expect(run(m, 10, 0, 3)).toBe(0);
    expect(run(m, 10, 0)).toBe(0);
  });
});
