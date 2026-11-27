/** Phase 8-1: the original horse model (GLB) and its runtime instancing. */
import { Vector3, type SkinnedMesh } from 'three';
import { describe, expect, it } from 'vitest';
import { AssetManager } from '../../graphics/AssetManager';
import { COATS, buildOf, coatOf, instantiateHorse, markingsOf } from '../../graphics/HorseModel';
import { HORSE_BONES } from '../../graphics/models/HorseModelBuilder';
import { FIELD } from '../helpers/fixtures';
import { horseTemplate, loadGlb } from '../helpers/models';

/** Lowest skinned vertex (bind pose with current bones). */
function lowestVertexY(mesh: SkinnedMesh): number {
  mesh.updateMatrixWorld(true);
  mesh.skeleton.update();
  const v = new Vector3();
  let min = Infinity;
  const n = mesh.geometry.attributes.position!.count;
  for (let i = 0; i < n; i += 3) {
    mesh.getVertexPosition(i, v);
    v.applyMatrix4(mesh.matrixWorld);
    min = Math.min(min, v.y);
  }
  return min;
}

describe('horse.glb', () => {
  it('loads with the full skeleton, body and tack meshes, masks and build morphs', async () => {
    const gltf = await loadGlb('horses/horse.glb');
    const names = new Set<string>();
    gltf.scene.traverse((o) => names.add(o.name));
    for (const [bone] of HORSE_BONES) expect(names.has(bone)).toBe(true);
    expect(names.has('horse_body')).toBe(true);
    expect(names.has('horse_tack')).toBe(true);
    const body = gltf.scene.getObjectByName('horse_body') as SkinnedMesh;
    expect(body.isSkinnedMesh).toBe(true);
    expect(body.skeleton.bones.length).toBe(HORSE_BONES.length);
    expect(body.geometry.attributes.color).toBeDefined();
    expect(Object.keys(body.morphTargetDictionary ?? {}).sort()).toEqual(['bone', 'muscle']);
    // masks: some points (dark legs), some hoof, some muzzle
    const c = body.geometry.attributes.color!;
    let points = 0;
    let hoof = 0;
    let skin = 0;
    for (let i = 0; i < c.count; i++) {
      if (c.getX(i) > 0.5) points++;
      if (c.getY(i) > 0.5) hoof++;
      if (c.getZ(i) > 0.5) skin++;
    }
    expect(points).toBeGreaterThan(100);
    expect(hoof).toBeGreaterThan(20);
    expect(skin).toBeGreaterThan(10);
  });

  it('stands on its hooves: the lowest vertex is on the ground', async () => {
    const body = (await horseTemplate()).getObjectByName('horse_body') as SkinnedMesh;
    expect(Math.abs(lowestVertexY(body))).toBeLessThan(0.02);
  });
});

describe('runtime horses', () => {
  it('every horse keeps its hooves on the ground whatever its build', async () => {
    const tpl = await horseTemplate();
    for (const h of FIELD.slice(0, 8)) {
      const inst = instantiateHorse(tpl, h, 0xd83a34);
      expect(Math.abs(lowestVertexY(inst.body))).toBeLessThan(0.025);
    }
  });

  it('individual build comes from the horse data, not just colour', async () => {
    const tpl = await horseTemplate();
    const builds = FIELD.map(buildOf);
    const spread = (k: keyof (typeof builds)[number]) => Math.max(...builds.map((b) => b[k])) - Math.min(...builds.map((b) => b[k]));
    expect(spread('muscle')).toBeGreaterThan(0.1);
    expect(spread('neck')).toBeGreaterThan(0.02);
    expect(spread('size')).toBeGreaterThan(0.01);
    const a = instantiateHorse(tpl, FIELD[0]!, 0);
    const b = instantiateHorse(tpl, { ...FIELD[0]!, abilities: { ...FIELD[0]!.abilities, power: 95, burst: 95, strideAptitude: 95 } }, 0);
    expect(b.body.morphTargetInfluences![0]).toBeGreaterThan(a.body.morphTargetInfluences![0]!);
    expect(b.bones.get('head')!.position.length()).toBeGreaterThan(a.bones.get('head')!.position.length());
    // shared geometry, separate skeletons and materials
    expect(a.body.geometry).toBe(b.body.geometry);
    expect(a.body.skeleton).not.toBe(b.body.skeleton);
    expect(a.body.material).not.toBe(b.body.material);
  });

  it('has the coats (鹿毛・黒鹿毛・青鹿毛・青毛・栗毛・栃栗毛・芦毛・白毛) and maps data names to them', () => {
    expect(Object.values(COATS).map((c) => c.label)).toEqual(['鹿毛', '黒鹿毛', '青鹿毛', '青毛', '栗毛', '栃栗毛', '芦毛', '白毛']);
    expect(coatOf('栃栗毛')).toBe(COATS['liver chestnut']);
    // 栃栗毛: a dark chestnut with a light (flaxen) mane and tail
    const liver = coatOf('liver chestnut');
    const lum = (c: number) => ((c >> 16) & 255) + ((c >> 8) & 255) + (c & 255);
    expect(lum(liver.hair!)).toBeGreaterThan(lum(liver.body) * 1.5);
    expect(coatOf('grey').dapple).toBeGreaterThan(0);
    expect(coatOf('栗毛')).toBe(COATS.chestnut);
    expect(coatOf('unknown')).toBe(COATS.bay);
    expect(coatOf('bay').points).not.toBe(coatOf('bay').body); // dark points on a bay
  });

  it('gives each horse its own white markings, always the same for the same horse', () => {
    expect(markingsOf('h1')).toEqual(markingsOf('h1'));
    const all = FIELD.map((h) => JSON.stringify(markingsOf(h.id)));
    expect(new Set(all).size).toBeGreaterThan(9);
    for (const h of FIELD) for (const s of markingsOf(h.id).socks) expect(s === 0 || (s >= 0.12 && s <= 0.42)).toBe(true);
  });

  it('has a distant LOD body on the same skeleton and material, and bounds that hold every gait pose', async () => {
    const tpl = await horseTemplate();
    const inst = instantiateHorse(tpl, FIELD[0]!, 0xff0000, 1);
    expect(inst.lod1).not.toBeNull();
    const near = inst.body.geometry.getAttribute('position').count;
    const far = inst.lod1!.geometry.getAttribute('position').count;
    expect(far).toBeLessThan(near * 0.5);
    expect(inst.lod1!.skeleton.bones[0]).toBe(inst.body.skeleton.bones[0]);
    expect(inst.lod1!.material).toBe(inst.body.material);
    expect(inst.lod1!.visible).toBe(false);
    // the fixed bounding sphere contains the body in the most stretched gallop poses
    const { HorseAnimator } = await import('../../graphics/HorseAnimator');
    const anim = new HorseAnimator(inst.object, tpl.userData.clips ?? (await loadGlb('horses/horse.glb')).animations, inst.bones);
    const v = new Vector3();
    for (const phase of [0, 0.25, 0.5, 0.75]) {
      anim.update({ gait: 'gallop', speed: 18, phase, strideLength: 7.5, fatigue: 0, composure: 1, push: 1, sinceWhip: Infinity, accel: 0 });
      inst.object.updateMatrixWorld(true);
      const sphere = inst.body.boundingSphere!;
      for (let i = 0; i < near; i += 7) {
        inst.body.getVertexPosition(i, v);
        expect(v.distanceTo(sphere.center)).toBeLessThan(sphere.radius);
      }
    }
  });

  it('detects a model without the required parts', async () => {
    const tpl = (await horseTemplate()).clone();
    tpl.getObjectByName('horse_tack')!.removeFromParent();
    expect(() => instantiateHorse(tpl, FIELD[0]!, 0)).toThrow(/missing/);
  });

  it('records a model file that cannot be loaded instead of failing silently', async () => {
    const am = new AssetManager('file:///nonexistent/');
    const warn = console.warn;
    console.warn = () => {};
    try {
      expect(await am.load('horses/nope.glb')).toBeNull();
    } finally {
      console.warn = warn;
    }
    expect(am.missing.has('horses/nope.glb')).toBe(true);
  });
});
