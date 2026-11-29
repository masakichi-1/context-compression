import { describe, expect, it } from 'vitest';
import { TiltSteering } from '../../controller/TiltInput';

/** The gravity reading (device x, y) of a phone turned `deg` clockwise from upright: the vector turns the other way. */
const g = (deg: number, sign = 1) => {
  const r = (deg * Math.PI) / 180;
  return [sign * -9.8 * Math.sin(r), sign * 9.8 * Math.cos(r)] as const;
};
const run = (t: TiltSteering, deg: number, secs = 1, sign = 1) => {
  let s = t.update(...g(deg, sign), 0.016);
  for (let i = 0; i < secs * 60; i++) s = t.update(...g(deg, sign), 1 / 60);
  return s;
};

describe('riding by tilting the phone (Phase 10-E)', () => {
  it('level asks for nothing; turned right it is the right; turned left it is the left', () => {
    const t = new TiltSteering();
    t.calibrate(...g(0));
    expect(run(t, 0)).toBe('center');
    expect(run(t, 25)).toBe('right');
    expect(run(t, 0)).toBe('center');
    expect(run(t, -25)).toBe('left');
  });

  it('does not flip on a small wobble, and has hysteresis: it stays on the right until nearly level again', () => {
    const t = new TiltSteering();
    t.calibrate(...g(0));
    expect(run(t, 8)).toBe('center');
    expect(run(t, -8)).toBe('center');
    expect(run(t, 25)).toBe('right');
    expect(run(t, 11)).toBe('right');
    expect(run(t, 3)).toBe('center');
  });

  it('the answer is the same whichever sign convention the platform uses for gravity', () => {
    const a = new TiltSteering();
    const b = new TiltSteering();
    a.calibrate(...g(0, 1));
    b.calibrate(...g(0, -1));
    expect(run(a, 30, 1, 1)).toBe('right');
    expect(run(b, 30, 1, -1)).toBe('right');
  });

  it('the rest position follows a hand that settles at another angle, and a phone lying flat asks for nothing', () => {
    const t = new TiltSteering();
    t.calibrate(...g(0));
    // held 6° turned for a long time: stays centred, and the rest position moves there, so 25° more is the right
    for (let i = 0; i < 60 * 30; i++) t.update(...g(6), 1 / 60);
    expect(run(t, 6 + 25)).toBe('right');
    const flat = new TiltSteering();
    expect(flat.update(0, 0.1, 0.016)).toBe('center');
  });
});
