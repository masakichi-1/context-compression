import { PCFSoftShadowMap, WebGLRenderer } from 'three';
import type { CameraContext, CameraModeId, Vec3 } from '../camera/CameraModes';
import { GRAPHICS_PRESETS, type GraphicsConfig } from '../config/GraphicsConfig';
import type { FrameRenderer } from '../core/GameEngine';
import type { RaceManager } from '../racing/RaceManager';
import type { HorseSnapshot, SnapshotBuffer } from '../simulation/RaceSnapshot';
import { computePose } from './AnimationController';
import { CameraController } from './CameraController';
import { BRACKET_COLORS, HorseKit, HorseRig, bracketOf } from './HorseRenderer';
import { HorseInstancer } from './HorseInstancer';
import { HorseAnimator } from './HorseAnimator';
import { instantiateHorse, type HorseInstance } from './HorseModel';
import { JockeyRig } from './JockeyRenderer';
import type { AnimationClip, Group } from 'three';

/** A production horse in the scene (Phase 8): GLB model, its animator and its jockey. */
export interface SceneHorse {
  model: HorseInstance;
  animator: HorseAnimator;
  jockey: JockeyRig;
  lastSpeed: number;
  frame: number;
}
import { LightingManager } from './LightingManager';
import { SceneManager } from './SceneManager';

const SILKS = [0xc0392b, 0x2471a3, 0xf1c40f, 0x27ae60, 0x8e44ad, 0xe67e22, 0x16a085, 0xd35400, 0x2c3e50, 0xe84393, 0x00b894, 0x6c5ce7];

function hashColor(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return SILKS[h % SILKS.length]!;
}

/**
 * Scene-graph side of race rendering, independent of WebGL (testable in Node):
 * places and animates every rig from the interpolated snapshots and moves the
 * camera. Reads simulation state only (spec §9-1).
 */
export class RaceScene {
  readonly world: SceneManager;
  readonly lighting: LightingManager;
  readonly kit = new HorseKit();
  /** Primitive rigs (fallback when no horse model is loaded). */
  readonly rigs: HorseRig[];
  /** Production horses (Phase 8), when a horse model is loaded. */
  readonly horses: SceneHorse[];
  /** Draws all rigs as instanced batches; the rigs themselves are not in the scene. */
  readonly instancer: HorseInstancer;
  readonly cameras: CameraController;
  focus: number;
  private lastStrikes: number[];
  private sinceWhip: number[];
  private readonly finish: CameraContext['finish'];
  private readonly courseCentre: Vec3;
  lastSnapshots: HorseSnapshot[] = [];

  constructor(
    readonly race: RaceManager,
    readonly snapshots: SnapshotBuffer,
    readonly gfx: GraphicsConfig,
    focus = 0,
    aspect = 16 / 9,
    /** Loaded horse model template (GLB scene with gait clips in userData.clips); null = primitive fallback. */
    horseModel: Group | null = null,
  ) {
    this.world = new SceneManager(race.course, gfx);
    this.lighting = new LightingManager(this.world.scene, gfx);
    const n = race.runners.length;
    const clips = (horseModel?.userData.clips ?? []) as AnimationClip[];
    const production = horseModel !== null && clips.length > 0;
    this.horses = production
      ? race.runners.map((r, i) => {
          const cloth = BRACKET_COLORS[bracketOf(i + 1, n) - 1]!;
          const model = instantiateHorse(horseModel, r.entry.horse, cloth);
          model.object.traverse((o) => {
            o.castShadow = gfx.shadows;
          });
          const jockey = new JockeyRig(this.kit.jockey, hashColor(r.entry.jockey.id), cloth);
          jockey.root.traverse((o) => {
            o.castShadow = gfx.shadows;
          });
          model.bones.get('saddle')!.add(jockey.root);
          this.world.scene.add(model.object);
          return { model, animator: new HorseAnimator(model.object, clips, model.bones), jockey, lastSpeed: 0, frame: i };
        })
      : [];
    this.rigs = production
      ? []
      : race.runners.map((r, i) => new HorseRig(this.kit, r.entry.horse.coat, BRACKET_COLORS[bracketOf(i + 1, n) - 1]!, hashColor(r.entry.jockey.id)));
    this.instancer = new HorseInstancer(this.rigs, this.world.scene, gfx.shadows);
    this.cameras = new CameraController(aspect);
    this.world.scene.add(this.cameras.camera);
    this.focus = focus;
    this.lastStrikes = race.runners.map(() => 0);
    this.sinceWhip = race.runners.map(() => Infinity);
    const c = race.course;
    const f0 = c.geometry.pose(c.data.finishLine, 0, c.elevationAt(c.data.finishLine));
    const f1 = c.geometry.pose(c.data.finishLine, 1, c.elevationAt(c.data.finishLine));
    this.finish = {
      ...f0.position,
      outward: { x: f1.position.x - f0.position.x, y: 0, z: f1.position.z - f0.position.z },
      along: { x: Math.cos(f0.heading), y: 0, z: -Math.sin(f0.heading) },
    };
    let cx = 0;
    let cz = 0;
    const N = 64;
    for (let k = 0; k < N; k++) {
      const p = c.geometry.pose((k / N) * c.geometry.length, 0).position;
      cx += p.x / N;
      cz += p.z / N;
    }
    this.courseCentre = { x: cx, y: 0, z: cz };
  }

  setCameraMode(m: CameraModeId): void {
    this.cameras.setMode(m);
  }

  /** Update every rig and the camera for this frame. */
  update(alpha: number, dt: number): void {
    const snaps = this.snapshots.sample(alpha);
    this.lastSnapshots = snaps;
    const cam = this.cameras.camera.position;
    const course = this.race.course;
    const sign = course.data.direction === 'left' ? 1 : -1;
    snaps.forEach((s, i) => {
      const rig0 = this.rigs[i];
      const state = this.race.states[i]!;
      const rv = this.race.riderVisual(i);
      if (rv.whipStrikes > this.lastStrikes[i]!) this.sinceWhip[i] = 0;
      else this.sinceWhip[i]! += dt;
      this.lastStrikes[i] = rv.whipStrikes;
      const curvature = course.sample(state.courseProgress, state.lane).curvature;
      const pose = computePose({
        gait: s.gait,
        phase: s.phase,
        strideLength: s.strideLength,
        speed: s.speed,
        fatigue: s.fatigue,
        composure: s.composure,
        push: rv.push,
        posture: rv.posture,
        sinceWhip: this.sinceWhip[i]!,
        lateralAccel: sign * s.speed * s.speed * curvature,
      });
      const dist = Math.hypot(s.x - cam.x, s.y - cam.y, s.z - cam.z);
      const near = dist < this.gfx.lodAnimationDistance || i === this.focus;
      const h = this.horses[i];
      if (h) {
        h.model.object.position.set(s.x, s.y, s.z);
        h.model.object.rotation.y = s.heading;
        const accel = dt > 0 ? (s.speed - h.lastSpeed) / dt : 0;
        h.lastSpeed = s.speed;
        // distant horses animate every third frame (LOD); the focus horse always
        if (near || h.frame++ % 3 === 0) {
          h.animator.update({ gait: s.gait, speed: s.speed, phase: s.phase, strideLength: s.strideLength, fatigue: s.fatigue, composure: s.composure, push: rv.push, sinceWhip: this.sinceWhip[i]!, accel });
          h.jockey.apply(pose.jockey);
        }
        h.jockey.detail.visible = dist < this.gfx.lodDetailDistance || i === this.focus;
        return;
      }
      const rig = rig0!;
      rig.place(s.x, s.y, s.z, s.heading);
      rig.apply(pose, near);
      rig.setDetailVisible(dist < this.gfx.lodDetailDistance || i === this.focus);
    });

    const focusSnap = snaps[this.focus] ?? snaps[0]!;
    const fs = this.race.states[this.focus] ?? this.race.states[0]!;
    const o0 = course.worldPose(fs.courseProgress, fs.lane).position;
    const o1 = course.worldPose(fs.courseProgress, fs.lane + 1).position;
    const order = snaps.map((s, i) => ({ s, p: this.race.states[i]!.courseProgress })).sort((a, b) => b.p - a.p);
    const lead = order[0]!.s;
    const group = order.slice(0, 5);
    const groupCentre = {
      x: group.reduce((a, g) => a + g.s.x, 0) / group.length,
      y: group.reduce((a, g) => a + g.s.y, 0) / group.length,
      z: group.reduce((a, g) => a + g.s.z, 0) / group.length,
    };
    const bob = 0.07 * Math.sin(2 * Math.PI * (focusSnap.phase - 0.55));
    this.cameras.update(
      {
        focus: focusSnap,
        leader: lead,
        groupCentre,
        finish: this.finish,
        courseCentre: this.courseCentre,
        outwardAtFocus: { x: o1.x - o0.x, y: 0, z: o1.z - o0.z },
        bob,
      },
      dt,
    );
    this.lighting.follow(focusSnap.x, focusSnap.y, focusSnap.z);
    this.instancer.sync(this.rigs);
  }

  dispose(): void {
    this.instancer.dispose();
    this.world.dispose();
    this.kit.dispose();
  }
}

/** WebGL renderer for a race (spec §9). Registered with the GameEngine as a FrameRenderer. */
export class Renderer3D implements FrameRenderer {
  readonly gl: WebGLRenderer;
  view: RaceScene;
  private last = performance.now();
  /** Frames per second over the last second (for the perf readout). */
  fps = 0;
  private frames = 0;
  private fpsAt = performance.now();

  constructor(
    readonly canvas: HTMLCanvasElement,
    race: RaceManager,
    snapshots: SnapshotBuffer,
    readonly gfx: GraphicsConfig = GRAPHICS_PRESETS.medium,
    focus = 0,
    private readonly horseModel: Group | null = null,
  ) {
    this.gl = new WebGLRenderer({ canvas, antialias: gfx.antialias, powerPreference: 'high-performance' });
    this.gl.setPixelRatio(Math.min(window.devicePixelRatio || 1, gfx.pixelRatioCap));
    this.gl.shadowMap.enabled = gfx.shadows;
    this.gl.shadowMap.type = PCFSoftShadowMap;
    this.view = new RaceScene(race, snapshots, gfx, focus, canvas.clientWidth / Math.max(1, canvas.clientHeight), horseModel);
    this.resize();
  }

  /** Swap in another race (e.g. replay seek) while keeping the WebGL context. */
  setRace(race: RaceManager, snapshots: SnapshotBuffer, focus = 0): void {
    const mode = this.view.cameras.mode;
    this.view.dispose();
    this.view = new RaceScene(race, snapshots, this.gfx, focus, this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight), this.horseModel);
    this.view.setCameraMode(mode);
    this.resize();
  }

  resize(): void {
    const w = this.canvas.clientWidth || this.canvas.width;
    const h = this.canvas.clientHeight || this.canvas.height;
    this.gl.setSize(w, h, false);
    this.view.cameras.setAspect(w / Math.max(1, h));
  }

  render(alpha: number): void {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.view.update(alpha, dt);
    this.gl.render(this.view.world.scene, this.view.cameras.camera);
    this.frames++;
    if (now - this.fpsAt >= 1000) {
      this.fps = (this.frames * 1000) / (now - this.fpsAt);
      this.frames = 0;
      this.fpsAt = now;
    }
  }

  get drawCalls(): number {
    return this.gl.info.render.calls;
  }

  dispose(): void {
    this.view.dispose();
    this.gl.dispose();
  }
}
