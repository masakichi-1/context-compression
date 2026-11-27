/** Phase 9-1: track engine — transition spirals (clothoids). */
import { describe, expect, it } from 'vitest';
import { parseCourse } from '../../data/Validation';
import { RaceCourse } from '../../racing/RaceCourse';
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

describe('pockets and the straight course', () => {
  // an oval (lap 2·400 + 2·π·150) with a 250 m pocket joining the back straight's start
  const oval = spiralOval(150, 80, 400);
  const g0 = new TrackGeometry(oval, 'left');
  const backStart = 400 + 2 * 80 + 150 * (Math.PI - 80 / 150); // start of the second straight
  const base = {
    id: 'pocket-test', name: 'pocket', dataStatus: 'sample' as const, surface: 'turf' as const, direction: 'left' as const, width: 25,
    segments: oval, elevation: [{ s: 0, h: 0 }, { s: 500, h: 1.5 }], finishLine: 300, homeStraightLength: 300,
    chutes: [{ id: 'back', joinS: backStart + 100, segments: [{ type: 'straight' as const, length: 250 }] }],
  };
  const onLoop = ((base.finishLine - (backStart + 100)) % g0.length + g0.length) % g0.length;

  it('a start from the pocket: on the pocket, joining the loop smoothly, the official distance to the post', () => {
    const d = Math.round(onLoop + 150);
    const rc = new RaceCourse(parseCourse({ ...base, starts: [{ distance: d, chute: 'back' }] }), d, 'firm');
    expect(rc.chute).not.toBeNull();
    expect(rc.chute!.pre).toBeCloseTo(d - onLoop, 6);
    // continuity at the junction (position and heading)
    const a = rc.worldPose(rc.chute!.pre - 0.01, 5);
    const b = rc.worldPose(rc.chute!.pre + 0.01, 5);
    expect(Math.hypot(b.position.x - a.position.x, b.position.z - a.position.z)).toBeLessThan(0.05);
    expect(Math.abs(Math.atan2(Math.sin(b.heading - a.heading), Math.cos(b.heading - a.heading)))).toBeLessThan(1e-3);
    // the start is on the pocket, off the loop: ~150 m back along the straight pocket
    const j = rc.worldPose(rc.chute!.pre, 0).position;
    const st = rc.worldPose(0, 0).position;
    expect(Math.hypot(st.x - j.x, st.z - j.z)).toBeCloseTo(rc.chute!.pre, 3);
    expect(rc.chute!.pre).toBeGreaterThan(149);
    // the finish is at the post
    const fin = rc.worldPose(d, 0).position;
    const post = g0.pose(base.finishLine, 0).position;
    expect(Math.hypot(fin.x - post.x, fin.z - post.z)).toBeLessThan(0.05);
  });

  it('a distance the pocket cannot give is refused', () => {
    const d = Math.round(onLoop + 400); // pocket is 250 m
    expect(() => new RaceCourse(parseCourse({ ...base, starts: [{ distance: d, chute: 'back' }] }), d, 'firm')).toThrow(/does not start on pocket/);
  });

  it('a straight course is open: no wrapping, distance along the straight', () => {
    const rc = new RaceCourse(
      parseCourse({ id: 'straight-test', name: 'straight', dataStatus: 'sample', surface: 'turf', direction: 'left', width: 25, open: true,
        segments: [{ type: 'straight', length: 1100 }], elevation: [{ s: 0, h: 0 }, { s: 1100, h: 2 }], finishLine: 1050, homeStraightLength: 1050 }),
      1000, 'firm');
    const a = rc.worldPose(0, 0).position;
    const b = rc.worldPose(1000, 0).position;
    expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeCloseTo(1000, 6);
    expect(rc.sample(500, 3).curvature).toBe(0);
    expect(rc.elevationAt(1100)).toBeCloseTo(2, 6);
    expect(rc.elevationAt(0)).toBeCloseTo(0, 6); // not periodic
  });
});

describe('races on the new geometry', () => {
  it('18 horses run a pocket start to the finish', async () => {
    const { RaceManager } = await import('../../racing/RaceManager');
    const { fieldEntries } = await import('../helpers/fixtures');
    const oval = spiralOval(150, 80, 400);
    const g0 = new TrackGeometry(oval, 'left');
    const joinS = 400 + 2 * 80 + 150 * (Math.PI - 80 / 150) + 100;
    const onLoop = ((300 - joinS) % g0.length + g0.length) % g0.length;
    const d = Math.round(onLoop + 120);
    const course = parseCourse({
      id: 'pocket-race', name: 'pocket race', dataStatus: 'sample', surface: 'turf', direction: 'left', width: 25,
      segments: oval, elevation: [{ s: 0, h: 0 }], finishLine: 300, homeStraightLength: 300,
      chutes: [{ id: 'p', joinS, segments: [{ type: 'straight', length: 200 }] }], starts: [{ distance: d, chute: 'p' }],
    });
    const race = new RaceManager({ course, distance: d, going: 'firm', seed: 'pocket', entries: fieldEntries() });
    for (let k = 0; k < 60 * 300 && !race.isFinished; k++) race.simStep(1 / 60);
    expect(race.isFinished).toBe(true);
    for (const st of race.states) expect(Number.isFinite(st.speed) && st.courseProgress >= d).toBe(true);
  });
});

describe('A–D courses (temporary rail moved out)', () => {
  it('a 3 m offset adds 2π·3 m to the lap (東京 B − A = 18.8 m), stays closed and runs parallel to the A rail', async () => {
    const { courseVariant } = await import('../../racing/CourseVariants');
    const a = parseCourse({
      id: 'a', name: 'A', dataStatus: 'sample', surface: 'turf', direction: 'left', width: 31, widthRange: [31, 41],
      segments: spiralOval(150, 80, 400), elevation: [{ s: 0, h: 0 }, { s: 900, h: 2 }], finishLine: 300, homeStraightLength: 300,
    });
    const gA = new TrackGeometry(a.segments, a.direction);
    for (const o of [3, 6, 9]) {
      const v = courseVariant(a, o, `v${o}`, `offset ${o}`);
      const g = new TrackGeometry(v.segments, v.direction, { origin: v.origin });
      expect(g.length - gA.length).toBeCloseTo(2 * Math.PI * o, 1);
      expect(g.closureError).toBeLessThan(0.05);
      expect(v.width).toBe(31 - o);
      expect(v.widthRange).toEqual([31 - o, 41 - o]);
      // the finish post: o metres outside the A rail's post
      const pa = gA.pose(a.finishLine, o).position;
      const pv = g.pose(v.finishLine, 0).position;
      expect(Math.hypot(pa.x - pv.x, pa.z - pv.z)).toBeLessThan(0.05);
      // halfway round the far bend as well
      const sa = 400 + 80 + 150 * (Math.PI - 80 / 150) / 2;
      const qa = gA.pose(sa, o).position;
      const rcV = new RaceCourse(v, 1600, 'firm');
      void rcV;
      const sv = sa + o * (80 / 150 / 2 + (Math.PI - 80 / 150) / 2);
      const qv = g.pose(sv, 0).position;
      expect(Math.hypot(qa.x - qv.x, qa.z - qv.z)).toBeLessThan(0.1);
    }
  });
});
