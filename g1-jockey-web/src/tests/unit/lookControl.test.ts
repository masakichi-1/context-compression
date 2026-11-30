import { describe, expect, it } from 'vitest';
import { DRAG_DEAD_ZONE, LookControl, MAX_PITCH, MAX_YAW } from '../../ui/RaceScreen/LookControl';

describe('見回し (swipe to look around)', () => {
  it('a tap does not turn the head; a swipe right turns it right, left turns it left, a full width goes behind', () => {
    const l = new LookControl();
    l.down(100, 100);
    l.move(100 + DRAG_DEAD_ZONE - 2, 100, 400, 300);
    expect(l.yaw).toBe(0);
    l.up();
    // right: a negative yaw (the camera turns right)
    l.down(100, 100);
    l.move(200, 100, 400, 300);
    expect(l.yaw).toBeLessThan(0);
    expect(l.dragging).toBe(true);
    l.up();
    const left = new LookControl();
    left.down(300, 100);
    left.move(200, 100, 400, 300);
    expect(left.yaw).toBeGreaterThan(0);
    // a whole width: all the way round (behind), never beyond
    const back = new LookControl();
    back.down(0, 100);
    back.move(400, 100, 400, 300);
    expect(Math.abs(back.yaw)).toBeCloseTo(MAX_YAW, 5);
    back.move(4000, 100, 400, 300);
    expect(Math.abs(back.yaw)).toBeLessThanOrEqual(MAX_YAW + 1e-9);
  });

  it('up and down tilt a little, within limits', () => {
    const l = new LookControl();
    l.down(50, 150);
    l.move(50, -2000, 400, 300);
    expect(l.pitch).toBeCloseTo(MAX_PITCH, 5);
    l.move(50, 9000, 400, 300);
    expect(l.pitch).toBeCloseTo(-MAX_PITCH, 5);
  });

  it('the view stays while the finger is down, and eases back to the front after it lifts', () => {
    const l = new LookControl();
    l.down(0, 0);
    l.move(300, 0, 400, 300);
    const held = l.yaw;
    for (let i = 0; i < 60; i++) l.update(1 / 60);
    expect(l.yaw).toBeCloseTo(held, 9);
    l.up();
    let prev = Math.abs(l.yaw);
    for (let i = 0; i < 30; i++) {
      l.update(1 / 60);
      expect(Math.abs(l.yaw)).toBeLessThan(prev);
      prev = Math.abs(l.yaw);
    }
    for (let i = 0; i < 120; i++) l.update(1 / 60);
    expect(l.yaw).toBe(0);
    expect(l.pitch).toBe(0);
  });

  it('a new swipe starts from where the view is, so a second swipe goes on turning', () => {
    const l = new LookControl();
    l.down(0, 0);
    l.move(100, 0, 400, 300);
    const a = l.yaw;
    l.up();
    l.down(0, 0); // straight away, before it has come back
    l.move(100, 0, 400, 300);
    expect(Math.abs(l.yaw)).toBeGreaterThan(Math.abs(a));
  });
});
