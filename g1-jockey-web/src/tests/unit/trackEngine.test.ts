/** Phase 9-1: track engine — transition spirals (clothoids). */
import { describe, expect, it } from 'vitest';
import { parseCourse } from '../../data/Validation';
import { solveLayout } from '../../racing/LayoutSolver';
import { TrackGeometry, type TrackSegment } from '../../racing/TrackGeometry';

/** An oval whose bends start and end with spirals: straight, spiral in, arc, spiral out, … */
function spiralOval(R: number, Ls: number, straight: number): TrackSegment[] {
  const arcDeg = ((Math.PI - Ls / R) * 180) / Math.PI; // each bend turns 180°, spirals turn Ls/(2R) each
  const bend: TrackSegment[] = [
    { type: 'spiral', length: Ls, fromRadius: null, toRadius: R },
    { type: 'curve', radius: R, angleDeg: arcDeg },
    { type: 'spiral', length: Ls, fromRadius: R, toRadius: null },
  ];
  return [{ type: 'straight', length: straight }, ...bend, { type: 'straight', length: straight }, ...bend];
}

describe('transition spirals', () => {
  for (const dir of ['left', 'right'] as const) {
    it(`an oval with spiral transitions closes and turns exactly once (${dir})`, () => {
      const g = new TrackGeometry(spiralOval(150, 80, 400), dir);
      expect(g.closureError).toBeLessThan(0.05);
      const end = g.pose(g.length - 1e-6, 0).heading;
      const start = g.pose(0, 0).heading;
      expect(Math.abs(Math.atan2(Math.sin(end - start), Math.cos(end - start)))).toBeLessThan(1e-3);
      // lap = sum of the segment lengths
      expect(g.length).toBeCloseTo(2 * 400 + 2 * (2 * 80 + 150 * (Math.PI - 80 / 150)), 6);
    });
  }

  it('curvature is continuous: no jump between straight, spiral and arc (unlike straight → arc)', () => {
    const g = new TrackGeometry(spiralOval(150, 80, 400), 'left');
    let worst = 0;
    let prev = g.curvature(0, 0);
    for (let s = 0.5; s < g.length; s += 0.5) {
      const k = g.curvature(s, 0);
      worst = Math.max(worst, Math.abs(k - prev));
      prev = k;
    }
    expect(worst).toBeLessThan((1 / 150) * (0.5 / 80) * 1.01); // linear ramp over the spiral, nothing more
    const plain = new TrackGeometry([{ type: 'straight', length: 400 }, { type: 'curve', radius: 150, angleDeg: 180 }, { type: 'straight', length: 400 }, { type: 'curve', radius: 150, angleDeg: 180 }], 'left');
    expect(Math.abs(plain.curvature(400.1, 0) - plain.curvature(399.9, 0))).toBeCloseTo(1 / 150, 6);
  });

  it('positions along a spiral are smooth and the lane offset is perpendicular', () => {
    const g = new TrackGeometry(spiralOval(150, 80, 400), 'right');
    for (let s = 400; s < 480; s += 5) {
      const a = g.pose(s, 0).position;
      const b = g.pose(s + 0.5, 0).position;
      expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeCloseTo(0.5, 2); // arc length = distance on a smooth line
      const o = g.pose(s, 10).position;
      expect(Math.hypot(o.x - a.x, o.z - a.z)).toBeCloseTo(10, 6);
    }
    // outer lanes curve less in the spiral as well
    expect(g.curvature(470, 10)).toBeLessThan(g.curvature(470, 0));
  });

  it('course data accepts spiral segments', () => {
    const c = parseCourse({
      id: 'spiral-test', name: 'spiral', dataStatus: 'sample', surface: 'turf', direction: 'left', width: 25,
      segments: spiralOval(150, 80, 400), elevation: [{ s: 0, h: 0 }], finishLine: 300, homeStraightLength: 300,
    });
    expect(c.segments[1]).toEqual({ type: 'spiral', length: 80, fromRadius: null, toRadius: 150 });
  });
});

describe('layout solver', () => {
  /** Two bends of different radii with spirals; θ1 = angle of the first bend, the second turns the rest. */
  const build = ([home, R1, back, R2, Ls, th1]: number[]): TrackSegment[] => {
    const turn = (R: number) => (Ls! / R) * (180 / Math.PI); // two spirals of one bend turn Ls/R together
    const th2 = 360 - th1! - turn(R1!) - turn(R2!);
    return [
      { type: 'straight', length: home! },
      { type: 'spiral', length: Ls!, fromRadius: null, toRadius: R1! },
      { type: 'curve', radius: R1!, angleDeg: th1! },
      { type: 'spiral', length: Ls!, fromRadius: R1!, toRadius: null },
      { type: 'straight', length: back! },
      { type: 'spiral', length: Ls!, fromRadius: null, toRadius: R2! },
      { type: 'curve', radius: R2!, angleDeg: th2 },
      { type: 'spiral', length: Ls!, fromRadius: R2!, toRadius: null },
    ];
  };

  it('closes an asymmetric layout exactly and hits the official lap, moving only the estimated parameters', () => {
    const lap = 2083.1;
    const sol = solveLayout({
      build,
      direction: 'left',
      p0: [600, 110, 600, 130, 50, 180],
      free: [2, 3, 5],
      residuals: (g) => [g.length - lap],
    });
    expect(sol.residual).toBeLessThan(1e-5);
    expect(sol.geometry.closureError).toBeLessThan(1e-3);
    expect(sol.geometry.length).toBeCloseTo(lap, 3);
    // the fixed parameters did not move
    expect(sol.params[0]).toBe(600);
    expect(sol.params[1]).toBe(110);
    expect(sol.params[4]).toBe(50);
  });
});
