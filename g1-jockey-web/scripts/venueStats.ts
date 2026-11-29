// Draw calls and triangles of every JRA venue scene, with the venue textures (Phase 10-D) and without
// (the older procedural look). Usage: npx vite-node scripts/venueStats.ts
import { InstancedMesh, Texture, type Mesh, type Object3D } from 'three';
import { GRAPHICS_PRESETS } from '../src/config/GraphicsConfig';
import type { EnvTextures, VenueTextures } from '../src/graphics/environment/EnvAssets';
import { venueContext, type FacilitySpec } from '../src/graphics/environment/Facilities';
import { SceneManager } from '../src/graphics/SceneManager';
import { RaceCourse } from '../src/racing/RaceCourse';
import { builtVenue, VENUE_SPECS } from '../src/tests/helpers/jra';

const t = () => new Texture();
const venue = (): VenueTextures => ({ turfA: t(), turfB: t(), turfC: t(), turfNormal: t(), ground: t(), dirtA: t(), dirtB: t(), dirtNormal: t(), rake: t(), facadeFloor: t(), facadeGlass: t(), roofTruss: t(), roofTop: t(), concrete: t(), crowdSeated: t(), crowdStanding: t() });
const env = (v: boolean): EnvTextures => ({ turf: t(), turfNormal: t(), ground: t(), dirt: t(), dirtNormal: t(), leather: t(), leatherNormal: t(), satinNormal: t(), sky: t(), hdr: t() as never, venue: v ? venue() : null });
const meshes = (o: Object3D) => {
  const out: Mesh[] = [];
  o.traverse((x) => (x as Mesh).isMesh && x.visible && out.push(x as Mesh));
  return out;
};
const tris = (ms: Mesh[]) => ms.reduce((s, m) => s + ((m.geometry.getIndex()?.count ?? m.geometry.getAttribute('position').count) / 3) * ((m as InstancedMesh).isInstancedMesh ? (m as InstancedMesh).count : 1), 0);
for (const q of ['low', 'medium', 'high'] as const) {
  const row: string[] = [];
  for (const v of VENUE_SPECS) {
    const built = builtVenue(v.id);
    const race = built.find((b) => b.variant === 'A' || b.variant === '')!.data;
    const ctx = venueContext(built, v.facilities as FacilitySpec, race);
    const out: string[] = [];
    for (const withTex of [false, true]) {
      const sm = new SceneManager(new RaceCourse(race, race.starts![0]!.distance, 'good'), GRAPHICS_PRESETS[q], env(withTex), ctx);
      const ms = meshes(sm.scene);
      out.push(`${ms.length}/${(tris(ms) / 1000).toFixed(0)}k`);
    }
    row.push(`${v.id}:${out.join('→')}`);
  }
  console.log(q.padEnd(6), row.join('  '));
}
