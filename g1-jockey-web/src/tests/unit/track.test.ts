import { describe, expect, it } from 'vitest';
import { RaceCourse } from '../../racing/RaceCourse';
import { TrackGeometry, mod } from '../../racing/TrackGeometry';
import { FLAT_OVAL, NISHI, TOTO } from '../helpers/fixtures';

describe('TrackGeometry', () => {
  it('closes the sample layouts and computes length', () => {
    const g = new TrackGeometry(TOTO.segments, TOTO.direction);
    expect(g.isClosed()).toBe(true);
    expect(g.length).toBeCloseTo(500 * 2 + 100 * 2 + 2 * Math.PI * 120, 6);
    const n = new TrackGeometry(NISHI.segments, NISHI.direction);
    expect(n.isClosed()).toBe(true);
  });

  it('detects an open layout', () => {
    const g = new TrackGeometry([{ type: 'straight', length: 100 }, { type: 'curve', radius: 50, angleDeg: 90 }], 'left');
    expect(g.isClosed()).toBe(false);
  });

  it('is continuous along the rail: 1 m of s is 1 m of path', () => {
    for (const c of [TOTO, NISHI]) {
      const g = new TrackGeometry(c.segments, c.direction);
      let prev = g.pose(0, 0).position;
      for (let s = 1; s <= g.length; s += 1) {
        const p = g.pose(s, 0).position;
        const d = Math.hypot(p.x - prev.x, p.z - prev.z);
        expect(d).toBeGreaterThan(0.99);
        expect(d).toBeLessThan(1.0001);
        prev = p;
      }
    }
  });

  it('places lane offsets on the outside of the rail at the given distance', () => {
    for (const c of [TOTO, NISHI]) {
      const g = new TrackGeometry(c.segments, c.direction);
      for (const s of [10, 520, 700, 1200, 1500]) {
        const rail = g.pose(s, 0).position;
        const out = g.pose(s, 8).position;
        expect(Math.hypot(out.x - rail.x, out.z - rail.z)).toBeCloseTo(8, 6);
      }
    }
  });

  it('turns counter-clockwise on left-handed and clockwise on right-handed courses', () => {
    const left = new TrackGeometry(TOTO.segments, 'left');
    const right = new TrackGeometry(TOTO.segments, 'right');
    // just inside the first curve
    const sCurve = 500 + 10;
    expect(left.pose(sCurve, 0).heading).toBeGreaterThan(0);
    expect(left.pose(sCurve, 0).heading).toBeLessThan(Math.PI);
    expect(right.pose(sCurve, 0).heading).toBeGreaterThan(Math.PI);
  });

  it('gives curvature 1/(R+d) on curves and 0 on straights', () => {
    const g = new TrackGeometry(TOTO.segments, TOTO.direction);
    expect(g.curvature(100, 5)).toBe(0);
    expect(g.curvature(550, 5)).toBeCloseTo(1 / 125);
  });

  it('mod handles negatives', () => {
    expect(mod(-10, 100)).toBe(90);
    expect(mod(250, 100)).toBe(50);
  });
});

describe('RaceCourse', () => {
  it('derives the start from finish line and distance', () => {
    const rc = new RaceCourse(TOTO, 2000, 'firm');
    const L = rc.geometry.length;
    expect(rc.startLoopS).toBeCloseTo(mod(TOTO.finishLine - 2000, L));
    expect(rc.loopS(2000)).toBeCloseTo(TOTO.finishLine);
  });

  it('interpolates a periodic elevation profile and its grade', () => {
    const rc = new RaceCourse(TOTO, 2000, 'firm');
    expect(rc.elevationAt(0)).toBeCloseTo(0);
    expect(rc.elevationAt(225)).toBeCloseTo(1.0);
    expect(rc.elevationAt(500)).toBeCloseTo(2.0);
    const L = rc.geometry.length;
    // wrap segment from s=1750 (h=0) back to s=0 (h=0) is flat
    expect(rc.elevationAt(L - 1)).toBeCloseTo(0);
    expect(rc.elevationAt(L + 225)).toBeCloseTo(1.0);
    // progress p where loopS = 225 is uphill
    const p = mod(225 - rc.startLoopS, L);
    expect(rc.sample(p, 0).grade).toBeCloseTo(2 / 150, 4);
  });

  it('rejects invalid course setups', () => {
    expect(() => new RaceCourse({ ...FLAT_OVAL, finishLine: 99999 }, 2000, 'firm')).toThrow(/finishLine/);
    expect(
      () => new RaceCourse({ ...FLAT_OVAL, segments: [{ type: 'straight', length: 100 }] }, 2000, 'firm'),
    ).toThrow(/not closed/);
    expect(() => new RaceCourse(FLAT_OVAL, 0, 'firm')).toThrow();
  });
});
