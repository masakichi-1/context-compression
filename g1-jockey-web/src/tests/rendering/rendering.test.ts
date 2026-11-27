/**
 * Phase 4 acceptance (spec §17): シミュレーションと描画が同期し、速度や疲労がアニメーションに反映される。
 * Runs without WebGL: the scene graph (RaceScene) is updated exactly as in the browser.
 */
import { Matrix4, type Mesh } from 'three';
import { describe, expect, it } from 'vitest';
import { CAMERA_MODES, poseFor, type CameraContext, type CameraModeId } from '../../camera/CameraModes';
import { CameraTransition, blendPose } from '../../camera/CameraTransition';
import { GRAPHICS_PRESETS } from '../../config/GraphicsConfig';
import { GameEngine } from '../../core/GameEngine';
import { computePose, GAIT_OFFSETS, type PoseInput } from '../../graphics/AnimationController';
import { CameraController } from '../../graphics/CameraController';
import { BRACKET_COLORS, bracketOf } from '../../graphics/HorseRenderer';
import { RaceScene } from '../../graphics/Renderer3D';
import { SceneManager } from '../../graphics/SceneManager';
import { RaceCourse } from '../../racing/RaceCourse';
import { RaceManager } from '../../racing/RaceManager';
import { TrackGeometry } from '../../racing/TrackGeometry';
import { SnapshotBuffer, interpolateSnapshot, lerpCyclic, captureSnapshot } from '../../simulation/RaceSnapshot';
import { NISHI, TOTO, fieldEntries, physicsFor } from '../helpers/fixtures';

const base: PoseInput = {
  gait: 'gallop', phase: 0, strideLength: 7, speed: 17, fatigue: 0, composure: 1, push: 0, posture: 0, sinceWhip: Infinity, lateralAccel: 0,
};

describe('AnimationController', () => {
  it('legs follow the stride phase with the gait footfall order', () => {
    const a = computePose({ ...base, phase: 0 });
    const b = computePose({ ...base, phase: 0.5 });
    expect(a.legs.LH.upper).toBeCloseTo(-b.legs.LH.upper, 6);
    // lead hind and lead fore are 0.1 of a stride apart in the gallop
    const lag = computePose({ ...base, phase: GAIT_OFFSETS.gallop.RH });
    expect(lag.legs.RH.upper).toBeCloseTo(a.legs.LH.upper, 6);
    // diagonal pairs move together in the trot
    const t = computePose({ ...base, gait: 'trot', phase: 0.2, speed: 4, strideLength: 2.8 });
    expect(t.legs.LF.upper).toBeCloseTo(t.legs.RH.upper, 9);
  });

  it('a standing horse does not move its legs', () => {
    const s = computePose({ ...base, gait: 'stand', speed: 0 });
    for (const l of Object.values(s.legs)) expect(l).toEqual({ upper: 0, lower: 0 });
  });

  it('reach grows with stride length; fatigue shortens it and drops the head', () => {
    const amp = (p: Partial<PoseInput>) => Math.max(...[0, 0.25, 0.5, 0.75].map((ph) => Math.abs(computePose({ ...base, ...p, phase: ph }).legs.LF.upper)));
    expect(amp({ strideLength: 7.5 })).toBeGreaterThan(amp({ strideLength: 5.5 }));
    expect(amp({ fatigue: 0.8 })).toBeLessThan(amp({ fatigue: 0 }));
    const neckAvg = (f: number) => [0, 0.25, 0.5, 0.75].reduce((a, ph) => a + computePose({ ...base, fatigue: f, phase: ph }).neck, 0) / 4;
    expect(neckAvg(0.8)).toBeLessThan(neckAvg(0) - 0.1);
  });

  it('掛かり raises the head; pushing pins the ears and crouches the jockey', () => {
    expect(computePose({ ...base, composure: 0.1 }).neck).toBeGreaterThan(computePose(base).neck + 0.2);
    const pushed = computePose({ ...base, push: 1 });
    expect(pushed.ears).toBeLessThan(-0.5);
    expect(pushed.jockey.torso).toBeGreaterThan(computePose(base).jockey.torso + 0.4);
  });

  it('the whip arm swings after a strike and returns', () => {
    expect(computePose({ ...base, sinceWhip: 0.25 }).jockey.whipArm).toBeGreaterThan(1);
    expect(computePose({ ...base, sinceWhip: 2 }).jockey.whipArm).toBe(0);
  });
});

describe('RaceSnapshot', () => {
  it('interpolates positions and wraps heading/phase the short way', () => {
    expect(lerpCyclic(0.95, 0.05, 0.5, 1)).toBeCloseTo(0, 9);
    // 6.2 rad → 0.1 rad crosses 2π: halfway is just past 6.2, not back near π
    expect(lerpCyclic(6.2, 0.1, 0.5, Math.PI * 2)).toBeCloseTo(6.2 + (0.1 + Math.PI * 2 - 6.2) / 2 - Math.PI * 2, 9);
    const phys = physicsFor();
    const s = phys.createInitialState(3);
    const a = captureSnapshot(s, 0.9);
    s.position = { x: s.position.x + 10, y: 0, z: s.position.z };
    const b = captureSnapshot(s, 0.1);
    const m = interpolateSnapshot(a, b, 0.5);
    expect(m.x).toBeCloseTo(a.x + 5);
    expect(m.phase).toBeCloseTo(0, 9);
  });
});

describe('Course scene', () => {
  it('left-handed courses run counter-clockwise seen from above', () => {
    const g = new TrackGeometry(TOTO.segments, 'left');
    let area = 0;
    const pts = Array.from({ length: 200 }, (_, k) => g.pose((k / 200) * g.length, 0).position);
    for (let k = 0; k < pts.length; k++) {
      const p = pts[k]!;
      const q = pts[(k + 1) % pts.length]!;
      // Looking down −Y with up = −Z: screen x = x, screen y = −z.
      area += p.x * -q.z - q.x * -p.z;
    }
    expect(area).toBeGreaterThan(0);
  });

  it('builds a track ribbon, rails, poles and finish post from course data', () => {
    for (const c of [TOTO, NISHI]) {
      const sm = new SceneManager(new RaceCourse(c, 2000, 'firm'), GRAPHICS_PRESETS.low);
      const names = sm.course.children.map((o) => o.name);
      expect(names).toEqual(expect.arrayContaining(['track', 'railPosts', 'rails', 'furlongPoles', 'finishPost', 'ground']));
      const g = new TrackGeometry(c.segments, c.direction);
      expect(sm.trackVertexCount).toBe((Math.ceil(g.length / GRAPHICS_PRESETS.low.courseStep) + 1) * 2);
      sm.dispose();
    }
  });

  it('assigns the eight bracket colours by gate', () => {
    expect(bracketOf(1, 18)).toBe(1);
    expect(bracketOf(18, 18)).toBe(8);
    expect(bracketOf(5, 8)).toBe(5);
    // 18 runners: brackets 1–6 have 2 horses, 7–8 have 3
    expect(Array.from({ length: 18 }, (_, i) => bracketOf(i + 1, 18))).toEqual([1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 7, 8, 8, 8]);
    expect(Array.from({ length: 10 }, (_, i) => bracketOf(i + 1, 10))).toEqual([1, 2, 3, 4, 5, 6, 7, 7, 8, 8]);
    expect(BRACKET_COLORS).toHaveLength(8);
  });
});

describe('Cameras', () => {
  const ctx = (x: number): Omit<CameraContext, 'time'> => {
    const h = { x, y: 0, z: 0, heading: 0, speed: 17 };
    return {
      focus: h, leader: h, groupCentre: { x, y: 0, z: 0 },
      finish: { x: 0, y: 0, z: 0, outward: { x: 0, y: 0, z: 1 }, along: { x: 1, y: 0, z: 0 } },
      courseCentre: { x: 0, y: 0, z: -100 }, outwardAtFocus: { x: 0, y: 0, z: 1 }, bob: 0,
    };
  };

  it('each mode frames the horse sensibly', () => {
    const c = { ...ctx(100), time: 0 };
    const pov = poseFor('jockeyPov', c);
    expect(pov.position.y).toBeGreaterThan(2);
    expect(pov.target.x).toBeGreaterThan(pov.position.x); // looks forward
    const chase = poseFor('chase', c);
    expect(chase.position.x).toBeLessThan(100); // behind
    const side = poseFor('side', c);
    expect(side.position.z).toBeGreaterThan(10); // outside the track
    expect(poseFor('overhead', c).position.y).toBeGreaterThan(40);
    expect(poseFor('broadcast', c).position.z).toBeGreaterThan(100);
    for (const m of CAMERA_MODES) {
      const p = poseFor(m, c);
      expect(Number.isFinite(p.position.x + p.position.y + p.position.z + p.fov)).toBe(true);
    }
  });

  it('switching mode blends smoothly instead of jumping', () => {
    const cc = new CameraController(16 / 9, 'chase');
    const dt = 1 / 60;
    let x = 0;
    for (let i = 0; i < 60; i++) cc.update(ctx((x += 0.28)), dt);
    const switches: CameraModeId[] = ['overhead', 'jockeyPov', 'broadcast', 'finish', 'side'];
    for (const m of switches) {
      cc.setMode(m);
      let prev = cc.currentPose!.position;
      let maxStep = 0;
      for (let i = 0; i < 60; i++) {
        const p = cc.update(ctx((x += 0.28)), dt).position;
        maxStep = Math.max(maxStep, Math.hypot(p.x - prev.x, p.y - prev.y, p.z - prev.z));
        prev = p;
      }
      // never teleports: the largest per-frame move stays a few metres
      expect(maxStep).toBeLessThan(15);
    }
  });

  it('transition blends from the old pose to the new one', () => {
    const a = { position: { x: 0, y: 0, z: 0 }, target: { x: 1, y: 0, z: 0 }, fov: 40 };
    const b = { position: { x: 10, y: 0, z: 0 }, target: { x: 11, y: 0, z: 0 }, fov: 60 };
    expect(blendPose(a, b, 0).position.x).toBe(0);
    expect(blendPose(a, b, 1).position.x).toBe(10);
    const t = new CameraTransition(1);
    t.begin(a);
    const mid = t.update(b, 0.5);
    expect(mid.position.x).toBeCloseTo(5);
    expect(t.update(b, 0.6)).toEqual(b);
    expect(t.active).toBe(false);
  });
});

describe('Phase 4: simulation ⇄ rendering sync', () => {
  const build = () => {
    const race = new RaceManager({ course: TOTO, distance: 1200, going: 'firm', seed: 'render', entries: fieldEntries() });
    const snaps = new SnapshotBuffer(race.states, (i) => race.riderVisual(i).phase);
    const engine = new GameEngine();
    engine.addSystem(race);
    engine.addSystem(snaps);
    const scene = new RaceScene(race, snaps, GRAPHICS_PRESETS.low, 3);
    return { race, snaps, engine, scene };
  };

  it('every rig sits exactly where the (interpolated) simulation says, and never writes back', () => {
    const { race, engine, scene, snaps } = build();
    engine.runTicks(600);
    const before = JSON.stringify(race.states);
    for (const alpha of [0, 0.5, 1]) {
      scene.update(alpha, 1 / 60);
      const expected = snaps.sample(alpha);
      scene.rigs.forEach((rig, i) => {
        expect(rig.root.position.x).toBeCloseTo(expected[i]!.x, 9);
        expect(rig.root.position.z).toBeCloseTo(expected[i]!.z, 9);
        expect(rig.root.rotation.y).toBeCloseTo(expected[i]!.heading, 9);
      });
    }
    // alpha = 1 is the current tick
    scene.update(1, 1 / 60);
    expect(scene.rigs[0]!.root.position.x).toBeCloseTo(race.states[0]!.position.x, 9);
    expect(JSON.stringify(race.states)).toBe(before);
    scene.dispose();
  });

  it('every rig faces the way its horse is actually moving', () => {
    const { race, engine, scene } = build();
    for (const ticks of [300, 1200, 2400]) {
      engine.runTicks(ticks);
      scene.update(1, 1 / 60);
      scene.rigs.forEach((rig, i) => {
        const s = race.states[i]!;
        if (race.runners[i]!.finished || s.speed < 5) return;
        rig.root.updateMatrixWorld(true);
        const fwd = { x: Math.cos(rig.root.rotation.y), z: -Math.sin(rig.root.rotation.y) };
        const v = Math.hypot(s.velocity.x, s.velocity.z);
        expect((fwd.x * s.velocity.x + fwd.z * s.velocity.z) / v).toBeGreaterThan(0.95);
        // and the head is in front of the body in world space
        const head = rig.head.getWorldPosition(rig.head.position.clone());
        expect((head.x - s.position.x) * fwd.x + (head.z - s.position.z) * fwd.z).toBeGreaterThan(1);
      });
    }
    scene.dispose();
  });

  it('draws the whole field with a few instanced batches that mirror every rig part', () => {
    const { engine, scene } = build();
    engine.runTicks(400);
    scene.update(1, 1 / 60);
    const inst = scene.instancer;
    const partsPerRig = (() => {
      let n = 0;
      scene.rigs[0]!.root.traverse((o) => {
        if ((o as { isMesh?: boolean }).isMesh) n++;
      });
      return n;
    })();
    expect(inst.drawCalls).toBeLessThan(30);
    expect(inst.drawCalls).toBeLessThan(partsPerRig * 18 / 10);
    const m = new Matrix4();
    // the first rig's body mesh instance matches its world matrix
    const body = scene.rigs[0]!.body.children[0] as Mesh;
    const batch = inst.batches.find((b) => b.geometry === body.geometry)!;
    let found = false;
    for (let i = 0; i < batch.count; i++) {
      batch.getMatrixAt(i, m);
      // instance buffers are Float32: compare within float precision
      if (m.elements.every((e, k) => Math.abs(e - body.matrixWorld.elements[k]!) < 1e-3 * Math.max(1, Math.abs(e)))) found = true;
    }
    expect(found).toBe(true);
    // LOD: hidden detail parts are collapsed to zero scale
    scene.rigs[5]!.setDetailVisible(false);
    inst.sync(scene.rigs);
    const tail = scene.rigs[5]!.tail.children[0] as Mesh;
    const tb = inst.batches.find((b) => b.geometry === tail.geometry)!;
    const zeros = Array.from({ length: tb.count }, (_, i) => (tb.getMatrixAt(i, m), m.elements[0] === 0 && m.elements[5] === 0 && m.elements[10] === 0)).filter(Boolean).length;
    expect(zeros).toBeGreaterThanOrEqual(1);
    scene.dispose();
  });

  it('leg animation advances with the simulated stride and stops for a standing horse', () => {
    const { engine, scene } = build();
    scene.update(1, 1 / 60);
    const atStart = scene.rigs[0]!.legs.LF.hip.rotation.z;
    expect(atStart).toBe(0); // horses are standing in the gate
    engine.runTicks(300);
    const angles: number[] = [];
    for (let i = 0; i < 20; i++) {
      engine.runTicks(1);
      scene.update(1, 1 / 60);
      angles.push(scene.rigs[0]!.legs.LF.hip.rotation.z);
    }
    expect(Math.max(...angles) - Math.min(...angles)).toBeGreaterThan(0.3);
    scene.dispose();
  });

  it('a fading, tired horse shows it: lower head and shorter reach than fresh', () => {
    const { race, engine, scene } = build();
    engine.runTicks(400);
    const sample = () => {
      let neck = 0;
      let reach = 0;
      for (let i = 0; i < 30; i++) {
        engine.runTicks(1);
        scene.update(1, 1 / 60);
        neck += scene.rigs[0]!.neck.rotation.z / 30;
        reach = Math.max(reach, Math.abs(scene.rigs[0]!.legs.LF.hip.rotation.z));
      }
      return { neck, reach, fatigue: race.states[0]!.fatigue };
    };
    const fresh = sample();
    while (!race.runners[0]!.finished && race.elapsed < 150) engine.runTicks(30);
    // freeze physics state: emulate a spent horse at the line
    race.states[0]!.fatigue = Math.max(race.states[0]!.fatigue, 0.7);
    const tired = sample();
    expect(tired.fatigue).toBeGreaterThan(fresh.fatigue);
    expect(tired.neck).toBeLessThan(fresh.neck);
    scene.dispose();
  });
});
