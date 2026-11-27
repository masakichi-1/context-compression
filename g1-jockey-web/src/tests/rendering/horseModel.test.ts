/** Phase 8-1: the original horse model (GLB) and its runtime instancing. */
import { Vector3, type SkinnedMesh } from 'three';
import { describe, expect, it } from 'vitest';
import { AssetManager } from '../../graphics/AssetManager';
import { COATS, buildOf, coatOf, instantiateHorse } from '../../graphics/HorseModel';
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

  it('has the six coats (鹿毛・黒鹿毛・青鹿毛・栗毛・芦毛・白毛) and maps data names to them', () => {
    expect(Object.values(COATS).map((c) => c.label)).toEqual(['鹿毛', '黒鹿毛', '青鹿毛', '栗毛', '芦毛', '白毛']);
    expect(coatOf('grey').dapple).toBeGreaterThan(0);
    expect(coatOf('栗毛')).toBe(COATS.chestnut);
    expect(coatOf('unknown')).toBe(COATS.bay);
    expect(coatOf('bay').points).not.toBe(coatOf('bay').body); // dark points on a bay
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
