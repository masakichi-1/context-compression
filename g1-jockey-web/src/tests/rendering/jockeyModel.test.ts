/** Phase 8-3: production jockey model, riding animation, horse–jockey coupling, silks, cameras. */
import { MIN_EYE_ABOVE_GROUND } from '../../camera/JockeyPOV';
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { Vector3, type Bone, type Mesh, type SkinnedMesh } from 'three';
import { describe, expect, it } from 'vitest';
import { poseFor } from '../../camera/CameraModes';
import { GRAPHICS_PRESETS } from '../../config/GraphicsConfig';
import { GameEngine } from '../../core/GameEngine';
import { NEUTRAL_RIDER_INPUT } from '../../core/Types';
import { parseJockey } from '../../data/Validation';
import { HorseAnimator } from '../../graphics/HorseAnimator';
import { instantiateHorse, type HorseInstance } from '../../graphics/HorseModel';
import { JockeyAnimator, riderModes, type RiderAnimInput } from '../../graphics/JockeyAnimator';
import { instantiateJockey, setSilks, silksMaterial, type JockeyInstance } from '../../graphics/JockeyModel';
import { RaceScene } from '../../graphics/Renderer3D';
import { JOCKEY_BONES, JOCKEY_POS } from '../../graphics/models/JockeyModelBuilder';
import { BODY_PATTERNS, defaultSilks, silksOf, silksSchema, type JockeySilks } from '../../jockey/Silks';
import { RaceManager } from '../../racing/RaceManager';
import { SaveManager } from '../../save/SaveManager';
import { SnapshotBuffer } from '../../simulation/RaceSnapshot';
import { newCareer } from '../helpers/career';
import { AI_JOCKEYS, FIELD, TOTO, fieldEntries } from '../helpers/fixtures';
import { loadGlb } from '../helpers/models';
import { bakePosed, rayHit, topAt } from '../helpers/surface';

const horseGltf = await loadGlb('horses/horse.glb');
horseGltf.scene.userData.clips = horseGltf.animations;
const jockeyGltf = await loadGlb('jockeys/jockey.glb');
const HT = horseGltf.scene;
const JT = jockeyGltf.scene;

const SILKS: JockeySilks = { body: '#c8102e', bodyPattern: 'sash', bodyPatternColor: '#ffffff', sleeves: '#003da5', sleevePattern: 'hoops', sleevePatternColor: '#ffd100', cap: '#00843d', capPattern: 'quartered', capPatternColor: '#ffffff' };

const base = (over: Partial<RiderAnimInput> = {}): RiderAnimInput => ({
  gait: 'gallop', speed: 16.5, phase: 0.3, fatigue: 0, composure: 1, push: 0, restrain: 0, posture: 0, sinceWhip: Infinity, whipSide: 'right', sinceShowWhip: Infinity,
  accel: 0, lateralAccel: 0, finished: false, sinceFinish: 0, won: false, remaining: 1000, ...over,
});

interface Rig {
  horse: HorseInstance;
  jockey: JockeyInstance;
  ha: HorseAnimator;
  ja: JockeyAnimator;
  pose: (i: RiderAnimInput) => void;
}
function rig(): Rig {
  const horse = instantiateHorse(HT, FIELD[2]!, 0xd83a34, 3);
  const jockey = instantiateJockey(JT, SILKS);
  const ha = new HorseAnimator(horse.object, horseGltf.animations, horse.bones);
  const ja = new JockeyAnimator(horse, jockey);
  return {
    horse, jockey, ha, ja,
    pose: (i) => {
      ha.update({ gait: i.gait, speed: i.speed, phase: i.phase, strideLength: 7, fatigue: i.fatigue, composure: i.composure, push: i.push, sinceWhip: i.sinceWhip, accel: i.accel });
      ja.update(i);
      horse.object.updateMatrixWorld(true);
    },
  };
}

/** Riding situations covering every animation, at several stride phases. */
const SITUATIONS: [string, Partial<RiderAnimInput>][] = [
  ['静止', { gait: 'stand', speed: 0 }],
  ['常歩', { gait: 'walk', speed: 1.6 }],
  ['駈歩', { gait: 'canter', speed: 7 }],
  ['通常騎乗', {}],
  ['折り合い', { restrain: 0.2, composure: 0.4 }],
  ['手綱を引く', { restrain: 1, composure: 0.3, speed: 15 }],
  ['促す', { push: 0.25 }],
  ['追い', { push: 1 }],
  ['追い込み', { push: 1, remaining: 50 }],
  ['ムチ(振り上げ)', { push: 1, sinceWhip: 0.1 }],
  ['ムチ(打つ)', { push: 1, sinceWhip: 0.2, whipSide: 'left' }],
  ['見せムチ', { push: 0.5, sinceShowWhip: 0.4 }],
  ['疲れた馬', { push: 1, fatigue: 0.95, speed: 14 }],
  ['加速', { push: 1, accel: 4 }],
  ['減速', { accel: -4 }],
  ['コーナー', { lateralAccel: 9 }],
  ['姿勢:低く', { posture: 1 }],
  ['姿勢:起こす', { posture: -1 }],
  ['ゴール後', { finished: true, sinceFinish: 3, speed: 9 }],
  ['勝利', { finished: true, sinceFinish: 2, won: true, speed: 9 }],
];

describe('jockey model (GLB)', () => {
  it('loads with the humanoid skeleton, both LOD meshes, silks regions and normalised skin weights', () => {
    const names = new Set<string>();
    JT.traverse((o) => names.add(o.name));
    for (const [n] of JOCKEY_BONES) expect(names.has(n), n).toBe(true);
    for (const m of ['jockey_body', 'jockey_lod1'] as const) {
      const mesh = JT.getObjectByName(m) as SkinnedMesh;
      expect(mesh.isSkinnedMesh).toBe(true);
      const g = mesh.geometry;
      const region = g.getAttribute('_region');
      expect(region).toBeTruthy();
      const regions = new Set<number>();
      for (let i = 0; i < region.count; i++) regions.add(Math.round(region.getX(i)));
      expect([...regions].sort()).toEqual([0, 1, 2, 3, 4]); // fixed, body, sleeves, cap, cap button
      const w = g.getAttribute('skinWeight');
      for (let i = 0; i < w.count; i++) expect(w.getX(i) + w.getY(i) + w.getZ(i) + w.getW(i)).toBeCloseTo(1, 5);
      expect(mesh.skeleton.bones).toHaveLength(JOCKEY_BONES.length);
    }
    const lod0 = (JT.getObjectByName('jockey_body') as Mesh).geometry.getAttribute('position').count;
    const lod1 = (JT.getObjectByName('jockey_lod1') as Mesh).geometry.getAttribute('position').count;
    expect(lod1).toBeLessThan(lod0 / 3);
  });

  it('stands on the ground in bind pose with human proportions', () => {
    const j = instantiateJockey(JT, SILKS);
    j.object.updateMatrixWorld(true);
    const p = bakePosed(j.body).geometry.getAttribute('position');
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < p.count; i++) {
      lo = Math.min(lo, p.getY(i));
      hi = Math.max(hi, p.getY(i));
    }
    expect(lo).toBeGreaterThan(-0.005);
    expect(lo).toBeLessThan(0.01);
    expect(hi).toBeGreaterThan(1.6); // a jockey with a helmet: about 1.6–1.7 m
    expect(hi).toBeLessThan(1.72);
  });

  it('a missing mesh or bone is detected instead of rendering a broken jockey', () => {
    const broken = JT.clone(true);
    broken.getObjectByName('jockey_lod1')!.removeFromParent();
    expect(() => instantiateJockey(broken, SILKS)).toThrow(/missing mesh/);
  });

  it('in every riding pose the body stays in one piece (no torn or collapsed triangles)', () => {
    const r = rig();
    const mesh = r.jockey.body;
    const g = mesh.geometry;
    const idx = g.getIndex()!;
    const bind = g.getAttribute('position');
    const a = new Vector3();
    const b = new Vector3();
    for (const [name, over] of SITUATIONS) {
      r.pose(base(over));
      const posed = bakePosed(mesh).geometry.getAttribute('position');
      let worst = 1;
      let least = 1;
      for (let t = 0; t < idx.count; t += 3) {
        for (const [i, j] of [[0, 1], [1, 2], [2, 0]] as const) {
          const u = idx.getX(t + i);
          const w = idx.getX(t + j);
          const l0 = a.fromBufferAttribute(bind, u).distanceTo(b.fromBufferAttribute(bind, w));
          if (l0 < 0.004) continue;
          const ratio = a.fromBufferAttribute(posed, u).distanceTo(b.fromBufferAttribute(posed, w)) / l0;
          worst = Math.max(worst, ratio);
          least = Math.min(least, ratio);
        }
      }
      // Skin and cloth stretch at the hip when the thigh flexes past 90° and fold at the nape
      // when the head is held up in the crouch (measured ≤ 2.3× and ≥ 0.26×); a tear or a
      // collapsed joint goes far beyond these limits.
      expect(worst, `${name}: torn`).toBeLessThan(2.5);
      expect(least, `${name}: collapsed`).toBeGreaterThan(0.22);
    }
  });
});

describe('勝負服 (silks)', () => {
  it('colours and patterns come from data and can be changed without a new shader', () => {
    const m = silksMaterial(SILKS);
    const u = m.userData.uniforms as Record<string, { value: { getHexString?: () => string } | number }>;
    expect((u.uBody!.value as { getHexString: () => string }).getHexString()).toBe('c8102e');
    expect(u.uBodyMode!.value).toBe(BODY_PATTERNS.indexOf('sash'));
    const key = m.customProgramCacheKey();
    setSilks(m, { ...SILKS, body: '#111111', bodyPattern: 'spots' });
    expect((u.uBody!.value as { getHexString: () => string }).getHexString()).toBe('111111');
    expect(u.uBodyMode!.value).toBe(BODY_PATTERNS.indexOf('spots'));
    expect(m.customProgramCacheKey()).toBe(key); // all jockeys share one program
    // the shader reads the region attribute and the bind-pose position for the patterns
    const shader = { uniforms: {}, vertexShader: '#include <common>\n#include <begin_vertex>', fragmentShader: '#include <common>\n#include <color_fragment>\n#include <roughnessmap_fragment>' };
    m.onBeforeCompile(shader as never, null as never);
    expect(shader.vertexShader).toContain('vRegion = _region');
    expect(shader.fragmentShader).toContain('silkColor(vRegion, vPat)');
  });

  it('defaults are deterministic per jockey and valid; stored silks win; bad data is rejected', () => {
    expect(defaultSilks('a')).toEqual(defaultSilks('a'));
    const all = AI_JOCKEYS.map((j) => JSON.stringify(silksOf(j)));
    expect(new Set(all).size).toBeGreaterThan(AI_JOCKEYS.length * 0.8);
    for (const j of AI_JOCKEYS) expect(() => silksSchema.parse(silksOf(j))).not.toThrow();
    expect(silksOf({ id: 'x', silks: SILKS })).toBe(SILKS);
    expect(() => silksSchema.parse({ ...SILKS, body: 'red' })).toThrow();
    expect(() => silksSchema.parse({ ...SILKS, bodyPattern: 'tartan' })).toThrow();
    // jockey data files may carry silks
    const j = parseJockey({ ...AI_JOCKEYS[0]!, silks: SILKS });
    expect(j.silks).toEqual(SILKS);
    expect(() => parseJockey({ ...AI_JOCKEYS[0]!, silks: { ...SILKS, cap: '#12' } })).toThrow();
  });

  it('the player sets silks in the career; they survive save/load and old saves without silks still load', async () => {
    const sm = new SaveManager(new IDBFactory());
    const old = newCareer('silks');
    expect(old.player.silks).toBeUndefined();
    await sm.save('old', old.state);
    expect((await sm.load('old'))!.career.jockeys[0]!.silks).toBeUndefined();
    old.setPlayerSilks(SILKS);
    await sm.save('new', old.state);
    const loaded = await sm.load('new');
    expect(loaded!.career.jockeys.find((j) => j.isPlayer)!.silks).toEqual(SILKS);
    expect(() => old.setPlayerSilks({ ...SILKS, sleeves: 'blue' })).toThrow();
  });
});

describe('riding animation follows the game state', () => {
  it('each animation is selected by its state, and never without it', () => {
    const m = (o: Partial<RiderAnimInput>) => riderModes(base(o));
    expect(m({ gait: 'stand', speed: 0 }).seated).toBe(1);
    expect(m({}).crouch).toBe(1);
    expect(m({}).whip + m({}).showWhip + m({}).drive + m({}).pull + m({}).post + m({}).celebrate).toBe(0);
    expect(m({ restrain: 0.2, composure: 0.4 }).settle).toBeGreaterThan(0.5);
    expect(m({ restrain: 0.2, composure: 1 }).settle).toBe(0); // a settled horse needs no settling
    expect(m({ restrain: 1 }).pull).toBe(1);
    expect(m({ push: 0.2 }).urge).toBeGreaterThan(0.5);
    expect(m({ push: 1 }).drive).toBe(1);
    expect(m({ push: 1, remaining: 1000 }).finishDrive).toBe(0);
    expect(m({ push: 1, remaining: 60 }).finishDrive).toBe(1);
    expect(m({ sinceWhip: 0.1 }).whip).toBe(1);
    expect(m({ sinceWhip: 0.7 }).whip).toBe(0);
    expect(m({ sinceShowWhip: 0.3 }).showWhip).toBe(1);
    expect(m({ fatigue: 0.9, push: 1 }).tiredHorse).toBe(1);
    expect(m({ finished: true, sinceFinish: 3 }).post).toBe(1);
    expect(m({ finished: true, sinceFinish: 2 }).celebrate).toBe(0); // only the winner celebrates
    expect(m({ finished: true, sinceFinish: 2, won: true }).celebrate).toBe(1);
    expect(m({ finished: true, sinceFinish: 6, won: true }).celebrate).toBe(0);
  });

  it('the whip moves only during a strike, on the struck side, and the reins pass to the other hand', () => {
    const r = rig();
    const whip = r.jockey.bones.get('whip')!;
    const tip = () => new Vector3(0, -0.6, 0).applyMatrix4(whip.matrixWorld);
    r.pose(base({ push: 1 }));
    const rest = r.horse.object.worldToLocal(tip());
    r.pose(base({ push: 1, sinceWhip: 0.1, whipSide: 'left' }));
    const raised = r.horse.object.worldToLocal(tip());
    expect(raised.y).toBeGreaterThan(rest.y + 0.5); // whip up
    expect(raised.z).toBeGreaterThan(0); // on the horse's left
    // during the strike both reins end in the right fist
    const fistR = r.ja.fist('R', new Vector3());
    const reinL = r.horse.bones.get('reinL')!.getWorldPosition(new Vector3());
    expect(reinL.distanceTo(fistR)).toBeLessThan(0.05);
    r.pose(base({ push: 1, sinceWhip: 0.2, whipSide: 'left' }));
    const hit = r.horse.object.worldToLocal(tip());
    expect(hit.x).toBeLessThan(0); // towards the hindquarters
    expect(hit.y).toBeLessThan(1.6);
  });

  it('pushing pumps the hands in rhythm with the stride; a steady ride keeps them quiet', () => {
    const r = rig();
    const reach = (o: Partial<RiderAnimInput>) => {
      const xs: number[] = [];
      for (let k = 0; k < 8; k++) {
        r.pose(base({ ...o, phase: k / 8 }));
        xs.push(r.horse.object.worldToLocal(r.ja.fist('L', new Vector3())).x);
      }
      return Math.max(...xs) - Math.min(...xs);
    };
    const quiet = reach({});
    const urge = reach({ push: 0.25 });
    const drive = reach({ push: 1 });
    const finish = reach({ push: 1, remaining: 50 });
    expect(urge).toBeGreaterThan(quiet);
    expect(drive).toBeGreaterThan(urge + 0.05);
    expect(finish).toBeGreaterThan(drive);
  });
});

describe('horse–jockey coupling', () => {
  const stirrupBall = (r: Rig, S: 'L' | 'R') => {
    const tread = r.horse.bones.get(`stirrup${S}`)!.getWorldPosition(new Vector3());
    const up = new Vector3().setFromMatrixColumn(r.horse.bones.get('saddle')!.matrixWorld, 1).normalize();
    return tread.addScaledVector(up, 0.016);
  };

  it('feet in the irons and fists on the reins in every animation and stride phase', () => {
    const r = rig();
    for (const [name, over] of SITUATIONS) {
      for (const phase of [0, 0.25, 0.5, 0.75]) {
        r.pose(base({ ...over, phase }));
        for (const S of ['L', 'R'] as const) {
          const toe = r.jockey.bones.get(`toe_${S}`)!.getWorldPosition(new Vector3());
          expect(toe.distanceTo(stirrupBall(r, S)), `${name} ${phase}: foot ${S} off the iron`).toBeLessThan(0.01);
        }
        const away = over.sinceWhip !== undefined || over.sinceShowWhip !== undefined || over.won;
        if (!away) {
          for (const S of ['L', 'R'] as const) {
            const rein = r.horse.bones.get(`rein${S}`)!.getWorldPosition(new Vector3());
            expect(rein.distanceTo(r.ja.fist(S, new Vector3())), `${name}: rein ${S}`).toBeLessThan(1e-6);
          }
        }
      }
    }
  });

  it('never sinks into the horse or the saddle, sits on the saddle at rest, and keeps the knees on the horse', () => {
    const r = rig();
    const bones = r.jockey.body.skeleton.bones;
    const torsoBones = new Set(['hips', 'spine1', 'spine2', 'chest', 'neck', 'head'].map((n) => bones.findIndex((b) => b.name === n)));
    const legBones = new Set(bones.map((b, i) => (/^(thigh|shin|foot|toe)_/.test(b.name) ? i : -1)).filter((i) => i >= 0));
    const si = r.jockey.body.geometry.getAttribute('skinIndex');
    const sw = r.jockey.body.geometry.getAttribute('skinWeight');
    const dominant = (i: number) => {
      let best = 0;
      for (let k = 1; k < 4; k++) if (sw.getComponent(i, k) > sw.getComponent(i, best)) best = k;
      return si.getComponent(i, best);
    };
    for (const [name, over] of SITUATIONS) {
      r.pose(base(over));
      const horse = bakePosed(r.horse.body);
      const tack = bakePosed(r.horse.tack);
      const local = (p: Vector3) => r.horse.object.worldToLocal(p.clone());
      const jp = bakePosed(r.jockey.body).geometry.getAttribute('position');
      const p = new Vector3();
      let seatGap = Infinity;
      let worstTorso = -Infinity;
      let worstLeg = -Infinity;
      for (let i = 0; i < jp.count; i += 3) {
        p.fromBufferAttribute(jp, i);
        const bone = dominant(i);
        if (torsoBones.has(bone)) {
          const top = Math.max(topAt(horse, p.x, p.z), topAt(tack, p.x, p.z));
          if (Number.isFinite(top)) {
            worstTorso = Math.max(worstTorso, top - p.y);
            seatGap = Math.min(seatGap, p.y - top);
          }
        } else if (legBones.has(bone) && local(p).y > 1.0) {
          // a leg vertex is inside the barrel if the surface, seen from its side, is further out than it
          const side = Math.sign(local(p).z) || 1;
          const from = p.clone().add(new Vector3(0, 0, side * 2));
          const d = rayHit(horse, from, new Vector3(0, 0, -side));
          if (Number.isFinite(d)) worstLeg = Math.max(worstLeg, side * (from.z - side * d - p.z));
        }
      }
      expect(worstTorso, `${name}: body sinks into the horse/saddle`).toBeLessThan(0.012);
      expect(worstLeg, `${name}: leg inside the horse`).toBeLessThan(0.02);
      if (name === '静止' || name === '常歩') expect(seatGap, `${name}: not sitting on the saddle`).toBeLessThan(0.03);
      // knees on the horse: nearest coat (down, inwards, diagonally) close to the knee joint;
      // the knee itself is ~5 cm thick and the saddle flap lies between
      for (const S of ['L', 'R'] as const) {
        const knee = r.jockey.bones.get(`shin_${S}`)!.getWorldPosition(new Vector3());
        const inward = -(S === 'L' ? 1 : -1);
        const gap = Math.min(...[new Vector3(0, 0, inward), new Vector3(0, -1, 0), new Vector3(0, -1, inward), new Vector3(0, -0.4, inward)].map((d) => rayHit(horse, knee, d)));
        expect(gap, `${name}: knee ${S} away from the horse`).toBeLessThan(0.18);
      }
    }
  }, 120_000); // ray casts against the dense imported body (31k vertices)

  it('follows the horse: rises and falls with the stride (partly absorbed) and leans into bends', () => {
    const r = rig();
    const hipY: number[] = [];
    const saddleY: number[] = [];
    for (let k = 0; k < 12; k++) {
      r.pose(base({ phase: k / 12 }));
      hipY.push(r.horse.object.worldToLocal(r.jockey.bones.get('hips')!.getWorldPosition(new Vector3())).y);
      saddleY.push(r.horse.object.worldToLocal(r.horse.bones.get('saddle')!.getWorldPosition(new Vector3())).y);
    }
    const range = (a: number[]) => Math.max(...a) - Math.min(...a);
    expect(range(saddleY)).toBeGreaterThan(0.05);
    expect(range(hipY)).toBeLessThan(range(saddleY)); // the legs absorb part of the bob
    expect(range(hipY)).toBeGreaterThan(0.005); // …but the rider is not frozen in the air
    r.pose(base({ lateralAccel: 9 }));
    const leanL = r.jockey.bones.get('head')!.getWorldPosition(new Vector3()).z;
    r.pose(base({ lateralAccel: -9 }));
    const leanR = r.jockey.bones.get('head')!.getWorldPosition(new Vector3()).z;
    expect(Math.abs(leanL - leanR)).toBeGreaterThan(0.1);
    // acceleration moves the weight forward
    r.pose(base({ accel: 4 }));
    const fwd = r.horse.object.worldToLocal(r.jockey.bones.get('chest')!.getWorldPosition(new Vector3())).x;
    r.pose(base({ accel: -4 }));
    const back = r.horse.object.worldToLocal(r.jockey.bones.get('chest')!.getWorldPosition(new Vector3())).x;
    expect(fwd).toBeGreaterThan(back + 0.03);
  });

  it('no drift over a long ride: after 20 000 random frames the pose equals a fresh animator’s', () => {
    const r = rig();
    let s = 1;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let k = 0; k < 20000; k++) {
      const [, over] = SITUATIONS[Math.floor(rnd() * SITUATIONS.length)]!;
      r.pose(base({ ...over, phase: rnd(), fatigue: rnd() * (over.fatigue ?? 0.5) }));
    }
    const probe = base({ push: 1, phase: 0.37 });
    r.pose(probe);
    const fresh = rig();
    fresh.pose(probe);
    for (const [n] of JOCKEY_BONES) {
      const a = r.jockey.bones.get(n)!;
      const b = fresh.jockey.bones.get(n)!;
      expect(a.quaternion.angleTo(b.quaternion), n).toBeLessThan(1e-6);
      expect(a.position.distanceTo(b.position), n).toBeLessThan(1e-6);
    }
  });
});

describe('Phase 8-3 in a race: 18 jockeys, silks, cameras, simulation untouched', () => {
  const build = (seed = 'jk', player = false) => {
    let strikeAt = 0;
    const entries = fieldEntries().map((e, i) =>
      player && i === 0
        ? {
            ...e,
            rider: () => {
              strikeAt++;
              return { ...NEUTRAL_RIDER_INPUT, push: 1, whip: strikeAt === 900 ? ('right' as const) : null };
            },
          }
        : e,
    );
    const race = new RaceManager({ course: TOTO, distance: 1200, going: 'firm', seed, entries });
    const snaps = new SnapshotBuffer(race.states, (i) => race.riderVisual(i).phase);
    const engine = new GameEngine();
    engine.addSystem(race);
    engine.addSystem(snaps);
    const scene = new RaceScene(race, snaps, GRAPHICS_PRESETS.medium, 0, 16 / 9, HT, JT);
    return { race, snaps, engine, scene };
  };

  it('every horse carries a production jockey in its own silks, with its number on the saddle cloth', () => {
    const { scene, race } = build();
    expect(scene.horses).toHaveLength(18);
    for (const [i, h] of scene.horses.entries()) {
      expect(h.jockey).not.toBeNull();
      expect(h.rig).toBeNull();
      expect(h.jockey!.object.parent?.name).toBe('saddle');
      expect(h.jockey!.material.userData.silks).toEqual(silksOf(race.runners[i]!.entry.jockey));
      expect((h.model.tack.material as unknown as { userData: { uniforms: { uNumber: { value: number } } } }).userData.uniforms.uNumber.value).toBe(i + 1);
    }
    const skeletons = new Set(scene.horses.map((h) => h.jockey!.body.skeleton));
    expect(skeletons.size).toBe(18); // own skeleton each…
    expect(new Set(scene.horses.map((h) => h.jockey!.body.geometry)).size).toBe(1); // …shared geometry
    scene.dispose();
  });

  it('runs a race without touching the simulation; poses differ between riders; distant jockeys use the light model', () => {
    const { scene, race, engine } = build();
    engine.runTicks(400);
    const before = JSON.stringify(race.states);
    for (let k = 0; k < 30; k++) scene.update(k / 30, 1 / 60);
    expect(JSON.stringify(race.states)).toBe(before);
    const chests = scene.horses.map((h) => h.jockey!.bones.get('chest')!.quaternion.clone());
    const distinct = new Set(chests.map((q) => q.toArray().map((x) => x.toFixed(4)).join()));
    expect(distinct.size).toBeGreaterThan(9); // not one shared animation
    const far = scene.horses.filter((h) => h.jockey!.lod1.visible);
    const near = scene.horses.filter((h) => h.jockey!.body.visible);
    expect(far.length + near.length).toBe(18);
    expect(near).toContain(scene.horses[0]); // the focus horse is always detailed
    scene.dispose();
  });

  it('a real whip strike in the race animates the whip, and only then', () => {
    const { scene, engine } = build('whip', true);
    const seen: number[] = [];
    for (let k = 0; k < 1000; k++) {
      engine.runTicks(1);
      scene.update(1, 1 / 60);
      seen.push(scene.horses[0]!.rider!.modes.whip);
    }
    const first = seen.indexOf(1);
    expect(first).toBeGreaterThanOrEqual(898);
    expect(first).toBeLessThanOrEqual(901);
    const strikeFrames = seen.filter((x) => x === 1).length;
    expect(strikeFrames).toBeGreaterThan(25);
    expect(strikeFrames).toBeLessThan(40); // 0.55 s at 60 fps
    scene.dispose();
  });

  it('the 騎手追従 camera sits behind and above the focus jockey; 騎手視点 looks from its eyes; switching changes nothing in the race', () => {
    const { scene, race, engine } = build();
    engine.runTicks(500);
    scene.update(1, 1 / 60);
    const head = scene.horses[0]!.jockey!.bones.get('head')!.getWorldPosition(new Vector3());
    const before = JSON.stringify(race.states);
    for (const mode of ['rider', 'jockeyPov', 'chase', 'side'] as const) {
      scene.setCameraMode(mode);
      for (let k = 0; k < 90; k++) scene.update(1, 1 / 60);
    }
    expect(JSON.stringify(race.states)).toBe(before);
    scene.setCameraMode('rider');
    for (let k = 0; k < 90; k++) scene.update(1, 1 / 60);
    const cam = scene.cameras.camera.position;
    const s = scene.lastSnapshots[0]!;
    const f = new Vector3(Math.cos(s.heading), 0, -Math.sin(s.heading));
    const rel = cam.clone().sub(head);
    expect(rel.dot(f)).toBeLessThan(-1.5); // behind
    expect(rel.y).toBeGreaterThan(0.8); // above, looking over the jockey to the ears
    const rv = scene.riderView()!;
    const pov = poseFor('jockeyPov', { focus: s, leader: s, groupCentre: s, finish: { ...s, outward: f, along: f }, courseCentre: s, outwardAtFocus: f, bob: 0, time: 0, rider: rv });
    // from the jockey's eyes, lifted (never lowered) when the crouch would put them below the horse's ears, and a little forward
    expect(Math.hypot(pov.position.x - rv.eye.x, pov.position.y - rv.eye.y, pov.position.z - rv.eye.z)).toBeLessThan(1.5);
    expect(pov.position.y).toBeGreaterThanOrEqual(rv.eye.y - 1e-9);
    expect(pov.position.y).toBeGreaterThanOrEqual(s.y + MIN_EYE_ABOVE_GROUND - 1e-9);
    expect(new Vector3(rv.eye.x, rv.eye.y, rv.eye.z).distanceTo(head)).toBeLessThan(0.3);
    scene.dispose();
  });

  it('falls back to the primitive jockey when the jockey model is missing', () => {
    const race = new RaceManager({ course: TOTO, distance: 1200, going: 'firm', seed: 'fb', entries: fieldEntries() });
    const snaps = new SnapshotBuffer(race.states, (i) => race.riderVisual(i).phase);
    const scene = new RaceScene(race, snaps, GRAPHICS_PRESETS.low, 0, 16 / 9, HT, null);
    expect(scene.horses.every((h) => h.jockey === null && h.rig !== null)).toBe(true);
    scene.update(1, 1 / 60);
    expect(scene.riderView()).toBeNull();
    scene.dispose();
  });
});

// keep the bind-pose table honest: limbs have human lengths
it('limb lengths are human (thigh ≈ shin ≈ 0.4 m, upper arm ≈ 0.29 m, forearm ≈ 0.25 m)', () => {
  const d = (a: string, b: string) => {
    const p = JOCKEY_POS[a]!;
    const q = JOCKEY_POS[b]!;
    return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
  };
  expect(d('thigh_L', 'shin_L')).toBeCloseTo(0.41, 1);
  expect(d('shin_L', 'foot_L')).toBeCloseTo(0.4, 1);
  expect(d('upperArm_L', 'forearm_L')).toBeCloseTo(0.29, 1);
  expect(d('forearm_L', 'hand_L')).toBeCloseTo(0.25, 1);
  void (null as unknown as Bone);
});
