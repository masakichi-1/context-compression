/** Phase 8-2: gait clips, animator and race integration of the production horse. */
import { Quaternion, Vector3, type AnimationClip, type SkinnedMesh } from 'three';
import { describe, expect, it } from 'vitest';
import { GRAPHICS_PRESETS } from '../../config/GraphicsConfig';
import { GameEngine } from '../../core/GameEngine';
import { HorseAnimator, gaitWeights, type HorseAnimInput } from '../../graphics/HorseAnimator';
import { instantiateHorse } from '../../graphics/HorseModel';
import { RaceScene } from '../../graphics/Renderer3D';
import { GAIT_CLIPS } from '../../graphics/models/HorseGaits';
import { RaceManager } from '../../racing/RaceManager';
import { SnapshotBuffer } from '../../simulation/RaceSnapshot';
import { FIELD, TOTO, fieldEntries } from '../helpers/fixtures';
import { loadGlb } from '../helpers/models';

const gltf = await loadGlb('horses/horse.glb');
const tpl = gltf.scene;
tpl.userData.clips = gltf.animations;
const clips = gltf.animations as AnimationClip[];

const input = (over: Partial<HorseAnimInput> = {}): HorseAnimInput => ({
  gait: 'gallop', speed: 16.5, phase: 0, strideLength: 7, fatigue: 0, composure: 1, push: 0, sinceWhip: Infinity, accel: 0, ...over,
});
const make = () => {
  const inst = instantiateHorse(tpl, FIELD[3]!, 0xd83a34);
  return { inst, anim: new HorseAnimator(inst.object, clips, inst.bones) };
};
const angle = (q: Quaternion) => 2 * Math.acos(Math.min(1, Math.abs(q.w)));

describe('gait clips', () => {
  it('the GLB carries one-stride clips for every gait', () => {
    expect(clips.map((c) => c.name).sort()).toEqual([...GAIT_CLIPS].sort());
    for (const c of clips) expect(c.duration).toBeCloseTo(1, 6);
  });

  it('gait weights blend continuously with speed and always sum to 1', () => {
    let prev = gaitWeights(0);
    for (let v = 0; v <= 19; v += 0.05) {
      const w = gaitWeights(v);
      expect(Object.values(w).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
      for (const k of Object.keys(w) as (keyof typeof w)[]) expect(Math.abs(w[k] - prev[k])).toBeLessThan(0.1);
      prev = w;
    }
    expect(gaitWeights(0).stand).toBe(1);
    expect(gaitWeights(17).gallop).toBe(1);
    expect(gaitWeights(7).canter).toBe(1);
  });
});

describe('HorseAnimator', () => {
  it('legs follow the simulated stride phase; a standing horse stands still', () => {
    const { inst, anim } = make();
    const shoulder = inst.bones.get('LF_shoulder')!;
    const qs: Quaternion[] = [];
    for (let k = 0; k < 16; k++) {
      anim.update(input({ phase: k / 16 }));
      qs.push(shoulder.quaternion.clone());
    }
    let sweep = 0;
    for (const a of qs) for (const b of qs) sweep = Math.max(sweep, angle(a.clone().invert().multiply(b)));
    expect(sweep).toBeGreaterThan(0.6); // the foreleg sweeps through the stride
    anim.update(input({ phase: 0.3 }));
    const a = shoulder.quaternion.clone();
    anim.update(input({ phase: 0.3 }));
    expect(shoulder.quaternion.equals(a)).toBe(true); // time comes only from the phase
    anim.update(input({ gait: 'stand', speed: 0, phase: 0.6 }));
    expect(angle(shoulder.quaternion)).toBeLessThan(0.01);
  });

  it('layered bones do not accumulate rotation over repeated frames', () => {
    const { inst, anim } = make();
    // three's mixer skips writing unchanged values, e.g. a horse standing in the gate
    const names = ['earL', 'neck2', 'neck1', 'head', 'tail1', 'pelvis', 'LF_shoulder', 'RH_hock'];
    const pelvis = inst.bones.get('pelvis')!;
    for (const over of [{ phase: 0.4, push: 1, fatigue: 0.5, composure: 0.3 }, { gait: 'stand' as const, speed: 0, phase: 0, composure: 0.2 }]) {
      anim.update(input(over));
      const first = names.map((n) => inst.bones.get(n)!.quaternion.clone());
      const y = pelvis.position.y;
      for (let k = 0; k < 50; k++) anim.update(input(over));
      names.forEach((n, j) => expect(angle(first[j]!.clone().invert().multiply(inst.bones.get(n)!.quaternion)), n).toBeLessThan(1e-6));
      expect(pelvis.position.y).toBeCloseTo(y, 9);
    }
  });

  it('fatigue lowers the neck and shortens the reach; 掛かり raises the head; pushing pins the ears', () => {
    const { inst, anim } = make();
    const neck = inst.bones.get('neck1')!;
    const shoulder = inst.bones.get('LF_shoulder')!;
    const ear = inst.bones.get('earL')!;
    const sample = (over: Partial<HorseAnimInput>) => {
      let neckZ = 0;
      let reach = 0;
      for (const ph of [0, 0.25, 0.5, 0.75]) {
        anim.update(input({ phase: ph, ...over }));
        neckZ += neck.rotation.z / 4;
        reach = Math.max(reach, angle(shoulder.quaternion));
      }
      return { neckZ, reach, ear: ear.rotation.z };
    };
    const fresh = sample({});
    const tired = sample({ fatigue: 0.9 });
    const keen = sample({ composure: 0.1 });
    const pushed = sample({ push: 1 });
    expect(tired.neckZ).toBeLessThan(fresh.neckZ - 0.08);
    expect(tired.reach).toBeLessThan(fresh.reach);
    expect(keen.neckZ).toBeGreaterThan(fresh.neckZ + 0.1);
    expect(pushed.ear).toBeGreaterThan(fresh.ear + 0.5);
  });

  it('through a galloping stride the hooves reach the ground and never sink into it', () => {
    const { inst, anim } = make();
    const body = inst.body as SkinnedMesh;
    const v = new Vector3();
    const n = body.geometry.attributes.position!.count;
    let lowestEver = Infinity;
    let highestLow = -Infinity;
    for (let k = 0; k < 12; k++) {
      anim.update(input({ phase: k / 12 }));
      inst.object.updateMatrixWorld(true);
      body.skeleton.update();
      let low = Infinity;
      for (let i = 0; i < n; i += 2) {
        body.getVertexPosition(i, v);
        low = Math.min(low, v.applyMatrix4(body.matrixWorld).y);
      }
      lowestEver = Math.min(lowestEver, low);
      highestLow = Math.max(highestLow, low);
    }
    expect(lowestEver).toBeGreaterThan(-0.08); // not into the turf
    expect(lowestEver).toBeLessThan(0.06); // a hoof does reach the ground during the stride
    expect(highestLow).toBeLessThan(0.45); // suspension phase, but no flying
  });
});

describe('Phase 8-2: production horses in a race', () => {
  const build = () => {
    const race = new RaceManager({ course: TOTO, distance: 1200, going: 'firm', seed: 'prod', entries: fieldEntries() });
    const snaps = new SnapshotBuffer(race.states, (i) => race.riderVisual(i).phase);
    const engine = new GameEngine();
    engine.addSystem(race);
    engine.addSystem(snaps);
    const scene = new RaceScene(race, snaps, GRAPHICS_PRESETS.low, 2, 16 / 9, tpl);
    return { race, snaps, engine, scene };
  };

  it('uses the production model for all 18 horses, in sync with the simulation, read-only', () => {
    const { race, engine, scene, snaps } = build();
    expect(scene.horses).toHaveLength(18);
    expect(scene.rigs).toHaveLength(0);
    engine.runTicks(600);
    const before = JSON.stringify(race.states);
    for (const alpha of [0, 0.5, 1]) {
      scene.update(alpha, 1 / 60);
      const exp = snaps.sample(alpha);
      scene.horses.forEach((h, i) => {
        expect(h.model.object.position.x).toBeCloseTo(exp[i]!.x, 9);
        expect(h.model.object.position.z).toBeCloseTo(exp[i]!.z, 9);
        expect(h.model.object.rotation.y).toBeCloseTo(exp[i]!.heading, 9);
      });
    }
    expect(JSON.stringify(race.states)).toBe(before);
    // every horse wears its own saddle cloth colour by bracket and carries a jockey on the saddle
    const cloths = new Set(scene.horses.map((h) => (h.model.tack.material as unknown as { userData: { uniforms: { uCloth: { value: { getHex(): number } } } } }).userData.uniforms.uCloth.value.getHex()));
    expect(cloths.size).toBe(8);
    expect(scene.horses.every((h) => h.jockey.root.parent?.name === 'saddle')).toBe(true);
    scene.dispose();
  });

  it('horses in the gate stand; once running they gallop with the stride', () => {
    const { engine, scene } = build();
    scene.update(1, 1 / 60);
    const s0 = scene.horses[0]!.model.bones.get('LF_shoulder')!;
    expect(angle(s0.quaternion)).toBeLessThan(0.01);
    engine.runTicks(420);
    const angles: number[] = [];
    for (let k = 0; k < 20; k++) {
      engine.runTicks(1);
      scene.update(1, 1 / 60);
      angles.push(s0.rotation.z);
    }
    expect(Math.max(...angles) - Math.min(...angles)).toBeGreaterThan(0.4);
    scene.dispose();
  });
});
