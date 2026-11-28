import { describe, expect, it } from 'vitest';
import { parseCourse } from '../../data/Validation';
import { RaceCourse } from '../../racing/RaceCourse';
import { TrackGeometry } from '../../racing/TrackGeometry';
import { clearanceBetween } from '../../racing/VenueLayout';
import { builtVenue, OFFICIAL, VENUE_SPECS } from '../helpers/jra';

/**
 * Phase 9: every implemented JRA venue against the official table (jra-official.json).
 * Official numbers must hold exactly (lap, home straight, width, direction, start distances);
 * estimated ones (elevation from the digitised figures) within the stated reading error.
 */

function at(obj: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], obj);
}


for (const venue of VENUE_SPECS) {
  const off = OFFICIAL[venue.id]!;
  describe(`${venue.name} (${venue.id})`, () => {
    const built = builtVenue(venue.id);

    it('every course and variant parses, closes and has the official lap, straight, width and direction', () => {
      expect(built.length).toBeGreaterThan(0);
      for (const b of built) {
        const c = parseCourse(b.data);
        expect(c.direction).toBe(off.direction);
        const spec = venue.courses.find((s) => s.key === b.key)!;
        const g = new TrackGeometry(c.segments, c.direction, { origin: c.origin, open: c.open });
        const path = spec.official.variants[b.variant]!;
        const w = at(off, `${path}.width`) as [number, number];
        expect(c.width).toBe(Math.min(...w));
        expect(c.widthRange).toEqual([Math.min(...w), Math.max(...w)]);
        if (c.open) {
          expect(c.finishLine).toBe(spec.straightCourse!.length);
          continue;
        }
        expect(g.closureError, c.id).toBeLessThan(0.01);
        expect(Math.abs(g.closure.dHeading)).toBeLessThan(1e-6);
        expect(g.length).toBeCloseTo(at(off, `${path}.lap`) as number, 1);
        if (b.variant === 'A' || b.variant === '') {
          expect(c.finishLine).toBe(at(off, spec.official.straight ?? `${path}.straight`));
        }
      }
    });

    // smallest inner-rail radius: 80 m on turf; 70 m on dirt, which runs concentric with the
    // turf a gap inside (an estimate) and so has the tighter corners of a smaller oval
    it('curvature is continuous (transition curves) and no corner is tighter than 80 m (dirt 70 m)', () => {
      for (const b of built) {
        const c = b.data;
        const g = new TrackGeometry(c.segments, c.direction, { origin: c.origin, open: c.open });
        let prev = g.curvature(0, 0);
        let kMax = 0;
        for (let s = 0.5; s < g.length; s += 0.5) {
          const k = g.curvature(s, 0);
          expect(Math.abs(k - prev), `${c.id} at s=${s}`).toBeLessThan(1e-3);
          kMax = Math.max(kMax, k);
          prev = k;
        }
        expect(1 / kMax, c.id).toBeGreaterThan(c.surface === 'dirt' ? 70 : 80);
      }
    });

    it('elevation range matches the official 高低差 (digitised profile, ±0.15 m)', () => {
      for (const b of built) {
        const spec = venue.courses.find((s) => s.key === b.key)!;
        if (!spec.official.elevation) continue;
        const official = at(off, spec.official.elevation) as number;
        const hs = b.data.elevation.map((p) => p.h);
        expect(Math.max(...hs) - Math.min(...hs), b.data.id).toBeCloseTo(official, 0);
        expect(Math.abs(Math.max(...hs) - Math.min(...hs) - official), b.data.id).toBeLessThan(0.15);
      }
    });

    it('every official start distance gives a race whose path to the post is exactly that long', () => {
      for (const b of built) {
        const spec = venue.courses.find((s) => s.key === b.key)!;
        const official = at(off, spec.official.starts) as number[];
        expect(b.data.starts!.map((s) => s.distance)).toEqual(official);
        for (const d of official) {
          const rc = new RaceCourse(b.data, d, 'firm');
          // walk the rail line from the start to the post in 1 m steps
          let len = 0;
          let p = rc.worldPose(0, 0);
          let maxTurn = 0;
          for (let x = 1; x <= d; x++) {
            const q = rc.worldPose(x, 0);
            len += Math.hypot(q.position.x - p.position.x, q.position.z - p.position.z);
            maxTurn = Math.max(maxTurn, Math.abs(Math.atan2(Math.sin(q.heading - p.heading), Math.cos(q.heading - p.heading))));
            p = q;
          }
          expect(Math.abs(len - d), `${b.data.id} ${d} m`).toBeLessThan(0.5);
          expect(maxTurn, `${b.data.id} ${d} m: smooth`).toBeLessThan(1 / (b.data.surface === 'dirt' ? 70 : 80) + 1e-3);
          const g = new TrackGeometry(b.data.segments, b.data.direction, { origin: b.data.origin, open: b.data.open });
          const post = g.pose(b.data.finishLine, 0).position;
          expect(Math.hypot(p.position.x - post.x, p.position.z - post.z), `${b.data.id} ${d} m ends at the post`).toBeLessThan(0.05);
        }
      }
    });

    it('courses that share the goal line have their posts on one line across the track', () => {
      const posts = built
        .filter((b) => b.variant === 'A' || b.variant === '')
        .map((b) => {
          const g = new TrackGeometry(b.data.segments, b.data.direction, { origin: b.data.origin, open: b.data.open });
          return { id: b.data.id, ...g.pose2D(b.data.finishLine, 0) };
        });
      const p0 = posts[0]!;
      for (const p of posts) {
        // along the home straight's direction, all posts are at the same place
        const along = (p.x - p0.x) * Math.cos(p0.heading) + (p.y - p0.y) * Math.sin(p0.heading);
        expect(Math.abs(along), p.id).toBeLessThan(0.01);
      }
    });

    it('a course inside another one stays inside it all the way round (no overlap)', () => {
      for (const spec of venue.courses.filter((s) => s.inside)) {
        const inner = built.find((b) => b.key === spec.key && (b.variant === '' || b.variant === 'A'))!.data;
        const outer = built.find((b) => b.key === spec.inside!.course && b.variant === 'A')!.data;
        const gi = new TrackGeometry(inner.segments, inner.direction, { origin: inner.origin });
        const go = new TrackGeometry(outer.segments, outer.direction, { origin: outer.origin });
        const minGap = clearanceBetween(gi, inner.width, go); // the racing width, as drawn
        // the stated clearance (default 1 m; tighter where the official laps leave no more room)
        expect(minGap, `${inner.id} inside ${outer.id}`).toBeGreaterThan((spec.inside!.clearance ?? 1) - 0.05);
      }
    });
  });
}

describe('JRA venues: one race per course', () => {
  it('18 horses finish on every implemented course (a pocket start where the course has one)', async () => {
    const { RaceManager } = await import('../../racing/RaceManager');
    const { fieldEntries } = await import('../helpers/fixtures');
    for (const venue of VENUE_SPECS) {
      for (const b of builtVenue(venue.id).filter((x) => x.variant === 'A' || x.variant === '')) {
        const start = b.data.starts!.find((s) => s.chute) ?? b.data.starts![0]!;
        const race = new RaceManager({ course: b.data, distance: start.distance, going: 'good', seed: b.data.id, entries: fieldEntries() });
        for (let k = 0; k < 60 * 400 && !race.isFinished; k++) race.simStep(1 / 60);
        expect(race.isFinished, `${b.data.id} ${start.distance} m`).toBe(true);
        for (const st of race.states) {
          expect(Number.isFinite(st.speed), b.data.id).toBe(true);
          expect(st.lane, b.data.id).toBeGreaterThanOrEqual(-0.01);
          expect(st.lane, b.data.id).toBeLessThanOrEqual(b.data.width + 0.01);
        }
      }
    }
  }, 240_000);
});

describe('JRA venues differ from each other', () => {
  it('no two venues share a layout', () => {
    const sig = VENUE_SPECS.map((v) => JSON.stringify(builtVenue(v.id)[0]!.data.segments));
    expect(new Set(sig).size).toBe(sig.length);
  });
});
