/**
 * Phase 9-5: a race at a JRA venue draws the whole venue — its other courses with rails, and
 * its own facilities (stands built from the venue's data, big screen, ponds, landmarks,
 * surroundings) — within the draw-call budget. Runs without WebGL (the scene graph only).
 */
import { Box3, Mesh, type Object3D } from 'three';
import { describe, expect, it } from 'vitest';
import { GRAPHICS_PRESETS } from '../../config/GraphicsConfig';
import { venueContext, type FacilitySpec } from '../../graphics/environment/Facilities';
import { SceneManager } from '../../graphics/SceneManager';
import { RaceCourse } from '../../racing/RaceCourse';
import { builtVenue, VENUE_SPECS } from '../helpers/jra';

function meshes(o: Object3D): Mesh[] {
  const out: Mesh[] = [];
  o.traverse((x) => {
    if ((x as Mesh).isMesh && x.visible) out.push(x as Mesh);
  });
  return out;
}

const scenes = new Map<string, SceneManager>();
function sceneOf(id: string): SceneManager {
  let s = scenes.get(id);
  if (!s) {
    const spec = VENUE_SPECS.find((v) => v.id === id)!;
    const built = builtVenue(id);
    const race = built.find((b) => b.variant === 'A' || b.variant === '')!.data;
    const venue = venueContext(built, spec.facilities as FacilitySpec, race);
    s = new SceneManager(new RaceCourse(race, race.starts![0]!.distance, 'good'), GRAPHICS_PRESETS.low, null, venue);
    scenes.set(id, s);
  }
  return s;
}

describe('JRA venue scenes', () => {
  for (const v of VENUE_SPECS) {
    it(`${v.name}: every course of the venue is drawn with rails, and the venue's own facilities`, () => {
      const sm = sceneOf(v.id);
      const names = new Set<string>();
      sm.course.traverse((o) => names.add(o.name));
      const built = builtVenue(v.id).filter((b) => b.variant === 'A' || b.variant === '');
      // the race course is the track; every other part of the venue has its own strip and rails
      for (const b of built.slice(1)) {
        expect(names.has(`course-${b.data.id}`), `${b.data.id} drawn`).toBe(true);
        expect(names.has(`rails-${b.data.id}`), `${b.data.id} rails`).toBe(true);
      }
      expect(names.has('innerCourse')).toBe(false); // no generic second course at a real venue
      for (const n of ['track', 'ground', 'grandstand', 'screen', 'surroundings', 'trees', 'finishPost']) expect(names.has(n), n).toBe(true);
      const fac = v.facilities as FacilitySpec;
      if (fac.ponds?.length) expect(names.has('ponds')).toBe(true);
      if (fac.surroundings === 'sea') expect(names.has('sea')).toBe(true);
      for (const l of fac.landmarks ?? []) expect(names.has(l.name), l.name).toBe(true);
      // a modest number of draw calls (merged and instanced geometry)
      expect(meshes(sm.scene).length).toBeLessThan(80);
    });
  }

  it('the stands are built from each venue\'s data: their size differs between venues (not one model recoloured)', () => {
    const sizes = VENUE_SPECS.map((v) => {
      const g = sceneOf(v.id).course.getObjectByName('grandstand')!;
      const box = new Box3().setFromObject(g.getObjectByName('stand-concrete')!);
      return { id: v.id, height: Math.round(box.max.y - box.min.y), span: Math.round(Math.hypot(box.max.x - box.min.x, box.max.z - box.min.z)) };
    });
    expect(new Set(sizes.map((x) => `${x.height}/${x.span}`)).size).toBe(VENUE_SPECS.length);
    // the stand stands outside the outer rail of the course it faces, along the home straight near the goal
    for (const v of VENUE_SPECS) {
      const fac = v.facilities as FacilitySpec;
      expect(fac.stands.some((s) => s.from < 0 && s.to > 0) || fac.stands.length > 1, v.id).toBe(true);
    }
  });

  it('ground lies under every course of the venue (nothing buried)', () => {
    let worst = -Infinity;
    for (const v of VENUE_SPECS) {
      const sm = sceneOf(v.id);
      const ground = sm.course.getObjectByName('ground') as Mesh;
      const pos = ground.geometry.getAttribute('position');
      // sample the ground mesh height near each course's rail via the nearest vertex
      for (const b of builtVenue(v.id).filter((x) => x.variant === 'A' || x.variant === '')) {
        const rc = new RaceCourse(b.data, 1, 'good');
        for (let s = 0; s < rc.geometry.length; s += 97) {
          const p = rc.geometry.pose(s, rc.width / 2, rc.elevationAt(s)).position;
          let best = Infinity;
          let gy = 0;
          for (let i = 0; i < pos.count; i += 1) {
            const d = (pos.getX(i) - p.x) ** 2 + (pos.getZ(i) - p.z) ** 2;
            if (d < best) {
              best = d;
              gy = pos.getY(i);
            }
          }
          worst = Math.max(worst, gy - p.y);
        }
      }
    }
    expect(worst).toBeLessThan(0.05);
  }, 120_000);
});
