/**
 * The judges' tower and the big screen stand beside the courses, never on one (Phase 10-E): at 中山 the dirt course
 * runs inside the turf one, and a tower placed 4.5 m inside the turf rail stood on the dirt, at the finish.
 */
import { Box3, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { GRAPHICS_PRESETS } from '../../config/GraphicsConfig';
import { venueContext, type FacilitySpec } from '../../graphics/environment/Facilities';
import { SceneManager } from '../../graphics/SceneManager';
import { RaceCourse } from '../../racing/RaceCourse';
import { builtVenue, VENUE_SPECS } from '../helpers/jra';

describe('facilities are off the tracks', () => {
  for (const spec of VENUE_SPECS) {
    it(`${spec.id}: judge tower and big screen clear of every course`, () => {
      const built = builtVenue(spec.id);
      for (const c of built.filter((b) => b.variant === 'A' || b.variant === '')) {
        const data = c.data;
        const ctx = venueContext(built, spec.facilities as FacilitySpec, data);
        const rc = new RaceCourse(data, data.starts?.[0]?.distance ?? 1600, 'good');
        const sm = new SceneManager(rc, GRAPHICS_PRESETS.low, null, ctx);
        // every strip of every course: samples every 4 m along, every 2 m across
        const strip: Vector3[] = [];
        for (const k of [rc, ...ctx.others, ctx.main]) {
          for (let s = 0; s < k.geometry.length; s += 4) for (let l = 0; l <= k.width; l += 2) {
            const p = k.geometry.pose(s, l).position;
            strip.push(new Vector3(p.x, 0, p.z));
          }
        }
        for (const name of ['judgeTower', 'screen']) {
          const o = sm.course.getObjectByName(name);
          expect(o, `${c.data.id} ${name}`).toBeTruthy();
          const b = new Box3().setFromObject(o!);
          const centre = b.getCenter(new Vector3());
          const r = Math.min(3, Math.max(b.max.x - b.min.x, b.max.z - b.min.z) / 2);
          const hit = strip.find((p) => (p.x - centre.x) ** 2 + (p.z - centre.z) ** 2 < r * r);
          expect(hit, `${c.data.id}: ${name} stands on a track`).toBeUndefined();
        }
      }
    }, 120_000);
  }
});
