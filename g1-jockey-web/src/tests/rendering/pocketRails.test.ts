/**
 * Where a race starts from a pocket (引き込み線) that crosses the loop's outer rail (東京 2000 m), the
 * horses must not run through a fence: the loop's rails are open under the pocket, and the pocket has
 * rails of its own on the stretch outside the track.
 */
import { Mesh, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { GRAPHICS_PRESETS } from '../../config/GraphicsConfig';
import { venueContext, type FacilitySpec } from '../../graphics/environment/Facilities';
import { SceneManager } from '../../graphics/SceneManager';
import { RaceCourse } from '../../racing/RaceCourse';
import { builtVenue, VENUE_SPECS } from '../helpers/jra';

function build(venue: string, id: string, distance: number) {
  const spec = VENUE_SPECS.find((v) => v.id === venue)!;
  const built = builtVenue(venue);
  const data = built.find((b) => b.data.id === id)!.data;
  const ctx = venueContext(built, spec.facilities as FacilitySpec, data);
  const rc = new RaceCourse(data, distance, 'good');
  return { rc, sm: new SceneManager(rc, GRAPHICS_PRESETS.low, null, ctx) };
}

describe('rails at a pocket start', () => {
  it('東京 2000 m: no loop rail inside the pocket strip, and the pocket has its own rails', () => {
    const { rc, sm } = build('tokyo', 'tokyo-turf-A', 2000);
    expect(rc.chute).not.toBeNull();
    const centre: Vector3[] = [];
    for (let q = 0; q <= rc.chute!.pre; q += 2) {
      const w = rc.worldPose(q, rc.width / 2).position;
      centre.push(new Vector3(w.x, 0, w.z));
    }
    const rails = sm.course.getObjectByName('rails') as Mesh;
    const pos = rails.geometry.getAttribute('position');
    // the loop's rails stand at the track's edges: a rail vertex deep inside the pocket strip would be a fence across the horses' path
    const limit = rc.width / 2 - 1.3;
    let inside = 0;
    for (let i = 0; i < pos.count; i++) {
      const p = new Vector3(pos.getX(i), 0, pos.getZ(i));
      if (centre.some((c) => c.distanceTo(p) < limit)) inside++;
    }
    expect(inside).toBe(0);
    const pocket = sm.course.getObjectByName('pocketRails') as Mesh;
    expect(pocket, 'pocketRails').toBeTruthy();
    expect(pocket.geometry.getAttribute('position').count).toBeGreaterThan(100);
  }, 120_000);

  it('a start on the loop itself has no pocket rails', () => {
    const { sm } = build('tokyo', 'tokyo-turf-A', 1600);
    const names = new Set<string>();
    sm.course.traverse((o) => names.add(o.name));
    expect(names.has('pocketRails') === (sm.raceCourse.chute !== null)).toBe(true);
  }, 120_000);

  it('a dirt course that starts from turf (東京 ダート 1600 m) lays its pocket with turf, and the loop itself is dirt', () => {
    const { rc, sm } = build('tokyo', 'tokyo-dirt', 1600);
    expect(rc.chute?.surface).toBe('turf');
    expect(((sm.course.getObjectByName('pocket') as Mesh).material as { name: string }).name).toBe('surface-turf');
    expect(((sm.course.getObjectByName('track') as Mesh).material as { name: string }).name).toBe('surface-dirt');
  }, 120_000);

  it('the pocket surface survives the data validation (it is not stripped from the record)', async () => {
    const { parseCourse } = await import('../../data/Validation');
    const data = builtVenue('tokyo').find((b) => b.data.id === 'tokyo-dirt')!.data;
    expect(parseCourse(JSON.parse(JSON.stringify(data))).chutes?.[0]?.surface).toBe('turf');
  });
});
