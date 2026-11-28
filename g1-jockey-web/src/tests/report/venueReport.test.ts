// Phase 9-9: official vs built for every course of every venue, and the cost of each venue's scene.
// Run: REPORT_OUT=<file.json> npx vitest run src/tests/report (skipped otherwise)
import { it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { Mesh, type Object3D } from 'three';
import { GRAPHICS_PRESETS } from '../../config/GraphicsConfig';
import { venueContext, type FacilitySpec } from '../../graphics/environment/Facilities';
import { SceneManager } from '../../graphics/SceneManager';
import { RaceCourse } from '../../racing/RaceCourse';
import { TrackGeometry } from '../../racing/TrackGeometry';
import { builtVenue, OFFICIAL, VENUE_SPECS } from '../../tests/helpers/jra';

const at = (o: unknown, path: string) => path.split('.').reduce<unknown>((x, k) => (x as Record<string, unknown>)[k], o);

it.skipIf(!process.env.REPORT_OUT)('report', { timeout: 600000 }, () => {
  const rows: unknown[] = [];
  const scenes: unknown[] = [];
  for (const v of VENUE_SPECS) {
    const off = OFFICIAL[v.id]!;
    const built = builtVenue(v.id);
    for (const b of built) {
      const spec = v.courses.find((c) => c.key === b.key)!;
      const path = spec.official.variants[b.variant]!;
      const c = b.data;
      const g = new TrackGeometry(c.segments, c.direction, { origin: c.origin, open: c.open });
      const hs = c.elevation.map((p) => p.h);
      let minR = Infinity;
      for (let s = 0; s < g.length; s += 2) {
        const r = g.sample(s).railRadius;
        if (r !== null) minR = Math.min(minR, r);
      }
      rows.push({
        id: c.id, name: c.name, venue: v.name,
        officialLap: c.open ? null : at(off, `${path}.lap`), lap: c.open ? null : +g.length.toFixed(2), closure: c.open ? null : +g.closureError.toFixed(4),
        officialStraight: b.variant === 'A' || b.variant === '' ? (c.open ? spec.straightCourse!.length : at(off, spec.official.straight ?? `${path}.straight`)) : null,
        straight: c.finishLine, width: c.widthRange, officialWidth: at(off, `${path}.width`),
        officialElevation: spec.official.elevation ? at(off, spec.official.elevation) : null, elevation: +(Math.max(...hs) - Math.min(...hs)).toFixed(2),
        starts: c.starts!.length, pocketStarts: c.starts!.filter((s) => s.chute).length, minRadius: Number.isFinite(minR) ? Math.round(minR) : null, grass: c.grass ?? null,
      });
    }
    const base = built.find((b) => b.variant === 'A' || b.variant === '')!.data;
    const venue = venueContext(built, v.facilities as FacilitySpec, base);
    for (const q of ['low', 'medium'] as const) {
      const t0 = performance.now();
      const sm = new SceneManager(new RaceCourse(base, base.starts![0]!.distance, 'good'), GRAPHICS_PRESETS[q], null, venue);
      const ms = performance.now() - t0;
      let meshes = 0;
      let tris = 0;
      sm.scene.traverse((o: Object3D) => {
        const m = o as Mesh;
        if (!m.isMesh) return;
        meshes++;
        const g = m.geometry;
        const n = (g.index ? g.index.count : g.getAttribute('position').count) / 3;
        const inst = (m as unknown as { count?: number; isInstancedMesh?: boolean }).isInstancedMesh ? (m as unknown as { count: number }).count : 1;
        tris += n * inst;
      });
      scenes.push({ venue: v.name, quality: q, buildMs: Math.round(ms), meshes, triangles: Math.round(tris) });
      sm.dispose();
    }
  }
  writeFileSync(process.env.REPORT_OUT!, JSON.stringify({ rows, scenes }, null, 1));
});
