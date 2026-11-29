/**
 * Phase 10-D: the venue built with the venue textures (photographic stands, spectator cards, turf and
 * sand tiles, trees). The tests run without WebGL, so the textures are empty `Texture` objects: what is
 * checked is the scene graph — every venue builds, draws a modest number of meshes, keeps the objects the
 * older tests rely on, and its spectators are instanced cards that face the track.
 */
import { Box3, InstancedMesh, Matrix4, Mesh, Texture, Vector3, type Object3D } from 'three';
import { describe, expect, it } from 'vitest';
import { GRAPHICS_PRESETS } from '../../config/GraphicsConfig';
import type { EnvTextures, VenueTextures } from '../../graphics/environment/EnvAssets';
import { venueContext, type FacilitySpec } from '../../graphics/environment/Facilities';
import { SceneManager } from '../../graphics/SceneManager';
import { RaceCourse } from '../../racing/RaceCourse';
import { builtVenue, VENUE_SPECS } from '../helpers/jra';

const t = () => new Texture();
const venueTex = (): VenueTextures => ({
  turfA: t(), turfB: t(), turfC: t(), turfNormal: t(), ground: t(), dirtA: t(), dirtB: t(), dirtNormal: t(), rake: t(),
  facadeFloor: t(), facadeGlass: t(), roofTruss: t(), concrete: t(), crowdSeated: t(), crowdStanding: t(),
});
const env = (): EnvTextures => ({ turf: t(), turfNormal: t(), ground: t(), dirt: t(), dirtNormal: t(), leather: t(), leatherNormal: t(), satinNormal: t(), sky: t(), hdr: t() as never, venue: venueTex() });

function meshes(o: Object3D): Mesh[] {
  const out: Mesh[] = [];
  o.traverse((x) => {
    if ((x as Mesh).isMesh && x.visible) out.push(x as Mesh);
  });
  return out;
}

const triangles = (ms: Mesh[]) => ms.reduce((s, m) => s + ((m.geometry.getIndex()?.count ?? m.geometry.getAttribute('position').count) / 3) * ((m as InstancedMesh).isInstancedMesh ? (m as InstancedMesh).count : 1), 0);

function sceneOf(id: string, quality: 'low' | 'medium' | 'high'): SceneManager {
  const spec = VENUE_SPECS.find((v) => v.id === id)!;
  const built = builtVenue(id);
  const race = built.find((b) => b.variant === 'A' || b.variant === '')!.data;
  const venue = venueContext(built, spec.facilities as FacilitySpec, race);
  return new SceneManager(new RaceCourse(race, race.starts![0]!.distance, 'good'), GRAPHICS_PRESETS[quality], env(), venue);
}

describe('JRA venue scenes with the venue textures (Phase 10-D)', () => {
  for (const v of VENUE_SPECS) {
    it(`${v.name}: builds with its stands, crowd cards and facilities in a modest number of draw calls`, () => {
      const sm = sceneOf(v.id, 'high');
      const names = new Set<string>();
      sm.course.traverse((o) => names.add(o.name));
      for (const n of ['track', 'ground', 'grandstand', 'screen', 'judgeTower', 'surroundings', 'trees', 'finishPost', 'crowd', 'stand-concrete', 'stand-roofUnder', 'crowdSeated', 'crowdStanding']) expect(names.has(n), n).toBe(true);
      const fac = v.facilities as FacilitySpec;
      // one facade, glass and roof mesh per stand, tinted by that stand's own data
      fac.stands.forEach((_, i) => {
        expect(names.has(`stand-roof-${i}`), `roof ${i}`).toBe(true);
        expect(names.has(`stand-facade-${i}`) || names.has(`stand-glass-${i}`), `facade ${i}`).toBe(true);
      });
      const ms = meshes(sm.scene);
      expect(ms.length).toBeLessThan(80);
      // the crowd and the trees are instanced: thousands of spectators are two draw calls
      const crowd = sm.course.getObjectByName('crowd')!;
      expect(meshes(crowd).length).toBe(2);
      const seated = crowd.getObjectByName('crowdSeated') as InstancedMesh;
      expect(seated.count).toBeGreaterThan(200);
      expect(triangles(ms)).toBeLessThan(2_000_000);
    });
  }

  it('the quality presets scale the crowd and the trees, and every preset stays within the draw-call budget', () => {
    const counts = (['low', 'medium', 'high'] as const).map((q) => {
      const sm = sceneOf('tokyo', q);
      const ms = meshes(sm.scene);
      const crowd = (sm.course.getObjectByName('crowdSeated') as InstancedMesh).count + (sm.course.getObjectByName('crowdStanding') as InstancedMesh).count;
      return { q, draws: ms.length, tris: triangles(ms), crowd };
    });
    for (const c of counts) expect(c.draws, c.q).toBeLessThan(80);
    // low draws fewer people than high (every other row, a thin apron)
    expect(counts[0]!.crowd).toBeLessThan(counts[2]!.crowd);
    expect(counts[0]!.tris).toBeLessThan(counts[2]!.tris);
  });

  it('the seated spectators sit on the stands, facing the track', () => {
    const sm = sceneOf('tokyo', 'high');
    const stand = sm.course.getObjectByName('stand-concrete') as Mesh;
    const box = new Box3().setFromObject(stand);
    const seated = sm.course.getObjectByName('crowdSeated') as InstancedMesh;
    const m = new Matrix4();
    let inside = 0;
    let facing = 0;
    const n = Math.min(seated.count, 400);
    const track = sm.raceCourse;
    const rail = track.geometry.pose(track.data.finishLine, track.width + 1).position;
    for (let i = 0; i < n; i++) {
      seated.getMatrixAt(i, m);
      const p = new Vector3().setFromMatrixPosition(m);
      if (box.expandByScalar(0.5).containsPoint(p)) inside++;
      // the card's own +z axis points to the track: from the card, the rail line is in front of it
      const z = new Vector3(0, 0, 1).transformDirection(m);
      const toRail = new Vector3(rail.x - p.x, 0, rail.z - p.z).normalize();
      if (Math.abs(z.y) < 0.2 && z.x * toRail.x + z.z * toRail.z > 0) facing++;
    }
    expect(inside / n).toBeGreaterThan(0.95);
    // (the home straight is long, so a rail point at the finish is only a rough direction: most cards face towards it)
    expect(facing / n).toBeGreaterThan(0.6);
  });

  it('turf, sand and lawn use the photographic tiles when they are given', () => {
    const sm = sceneOf('kyoto', 'high');
    const track = sm.course.getObjectByName('track') as Mesh;
    const mat = track.material as unknown as { defines?: Record<string, string>; userData: { uniforms: Record<string, { value: unknown }> } };
    expect(mat.defines).toHaveProperty('VENUE_TEX');
    expect(mat.userData.uniforms.uTA!.value).toBeInstanceOf(Texture);
    const ground = sm.course.getObjectByName('ground') as Mesh;
    expect((ground.material as { defines?: Record<string, string> }).defines).toHaveProperty('VENUE_TEX');
  });
});
