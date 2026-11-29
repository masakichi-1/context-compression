/**
 * No fence across the horses' path, whatever venue, course or start distance (Phase 10-E): the rails of the race's
 * own course, of the venue's other courses and of the pocket stand at the edges of the strip the race runs on; none
 * may stand inside it. (The fence positions depend on the distance: a pocket start crosses other rails.)
 */
import { Matrix4, Mesh, Vector3, type InstancedMesh } from 'three';
import { describe, expect, it } from 'vitest';
import { GRAPHICS_PRESETS } from '../../config/GraphicsConfig';
import { venueContext, type FacilitySpec } from '../../graphics/environment/Facilities';
import { SceneManager } from '../../graphics/SceneManager';
import { RaceCourse } from '../../racing/RaceCourse';
import { builtVenue, VENUE_SPECS } from '../helpers/jra';

/** Rail points (world x, z) of everything named rails* / railPosts* / pocketRails in the scene. */
function railPoints(sm: SceneManager): (Vector3 & { from?: string })[] {
  const out: (Vector3 & { from?: string })[] = [];
  sm.course.traverse((o) => {
    if (!/^(rails|railPosts|pocketRails)/.test(o.name)) return;
    const mesh = o as Mesh;
    const start = out.length;
    if ((o as InstancedMesh).isInstancedMesh) {
      const im = o as InstancedMesh;
      const m = new Matrix4();
      for (let i = 0; i < im.count; i++) {
        im.getMatrixAt(i, m);
        out.push(new Vector3(m.elements[12]!, 0, m.elements[14]!));
      }
    } else {
      const pos = mesh.geometry.getAttribute('position');
      for (let i = 0; i < pos.count; i += 4) out.push(new Vector3(pos.getX(i), 0, pos.getZ(i)));
    }
    for (let i = start; i < out.length; i++) out[i]!.from = o.name;
  });
  return out;
}

describe('rails never stand on the race path', () => {
  const combos: { venue: string; id: string; distance: number }[] = [];
  for (const spec of VENUE_SPECS) {
    for (const c of builtVenue(spec.id)) {
      for (const s of c.data.starts ?? []) combos.push({ venue: spec.id, id: c.data.id, distance: s.distance });
    }
  }
  it('there are many combinations to check', () => expect(combos.length).toBeGreaterThan(50));

  it.each(combos.map((c) => [`${c.id} ${c.distance} m`, c] as const))('%s', (_n, c) => {
    const spec = VENUE_SPECS.find((v) => v.id === c.venue)!;
    const built = builtVenue(c.venue);
    const data = built.find((b) => b.data.id === c.id)!.data;
    const ctx = venueContext(built, spec.facilities as FacilitySpec, data);
    const rc = new RaceCourse(data, c.distance, 'good');
    const sm = new SceneManager(rc, GRAPHICS_PRESETS.low, null, ctx);
    const path: Vector3[] = [];
    for (let q = 0; q <= c.distance; q += 3) {
      const w = rc.worldPose(q, rc.width / 2).position;
      path.push(new Vector3(w.x, 0, w.z));
    }
    const limit = rc.width / 2 - 1.5;
    const bad = railPoints(sm).filter((p) => path.some((x) => (x.x - p.x) ** 2 + (x.z - p.z) ** 2 < limit * limit));
    expect(bad.length, `${bad.length} rail points inside the strip, from ${[...new Set(bad.map((b) => b.from))].join(', ')}`).toBe(0);
  }, 60_000);
});
