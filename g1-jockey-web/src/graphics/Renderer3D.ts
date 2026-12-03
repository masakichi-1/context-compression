import { ACESFilmicToneMapping, PCFSoftShadowMap, PMREMGenerator, WebGLRenderer, type Texture } from 'three';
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
import { JockeyAnimator, type RiderAnimInput } from './JockeyAnimator';
import { instantiateJockey, type JockeyInstance } from './JockeyModel';
import { LightingManager } from './LightingManager';
import { SceneManager } from './SceneManager';
import type { VenueContext } from './environment/Facilities';
import { buildStartingGate, type StartingGate } from './environment/StartingGate';
import { Rain } from './environment/Rain';
import { weatherForGoing, type Weather } from '../core/Types';
import { silksOf } from '../jockey/Silks';
import type { EnvTextures } from './environment/EnvAssets';
import { frameAt, standSpan } from './environment/Venue';
import { Vector3, type AnimationClip, type Group } from 'three';

/** A production horse in the scene (Phase 8): GLB model, its animator and its jockey. */
export interface SceneHorse {
  model: HorseInstance;
  animator: HorseAnimator;
  /** Production jockey (Phase 8-3) and its animator; null when the jockey model is not loaded. */
  jockey: JockeyInstance | null;
  rider: JockeyAnimator | null;
  /** Primitive jockey, only when the jockey model is not loaded. */
  rig: JockeyRig | null;
  lastSpeed: number;
  frame: number;
  lastShows: number;
  sinceShow: number;
  sinceFinish: number;
  /** Rider input of the last animated frame (tests, debugging). */
  lastInput: RiderAnimInput | null;
}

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
  /** 天候 (Phase 9-6). */
  readonly weather: Weather;
  private readonly rain: Rain | null = null;
  /** The starting gate (Phase 10-E). */
  private readonly gate: StartingGate;

  constructor(
    readonly race: RaceManager,
    readonly snapshots: SnapshotBuffer,
    readonly gfx: GraphicsConfig,
    focus = 0,
    aspect = 16 / 9,
    /** Loaded horse model template (GLB scene with gait clips in userData.clips); null = primitive fallback. */
    horseModel: Group | null = null,
    /** Loaded jockey model template; null = primitive jockeys on the production horses. */
    jockeyModel: Group | null = null,
    /** Environment textures (Phase 8-4); null = plain colours. */
    readonly env: EnvTextures | null = null,
    /** The JRA venue the race is run at (Phase 9-5): its other courses and facilities. */
    private readonly venue: VenueContext | null = null,
  ) {
    this.world = new SceneManager(race.course, gfx, env, venue);
    this.lighting = new LightingManager(this.world.scene, gfx, env);
    this.weather = race.setup.weather ?? weatherForGoing(race.course.going);
    this.lighting.setWeather(this.weather);
    if (this.weather === 'rain') this.rain = new Rain(this.world.scene, gfx.quality === 'low' ? 1500 : 4000);
    const n = race.runners.length;
    this.gate = buildStartingGate(race.course, n, race.cfg);
    this.world.scene.add(this.gate.group);
    this.gate.update(race.elapsed);
    const clips = (horseModel?.userData.clips ?? []) as AnimationClip[];
    const production = horseModel !== null && clips.length > 0;
    this.horses = production
      ? race.runners.map((r, i) => {
          const cloth = BRACKET_COLORS[bracketOf(i + 1, n) - 1]!;
          // saddle cloth: bracket colour and the horse number (馬番)
          const model = instantiateHorse(horseModel, r.entry.horse, cloth, i + 1, env?.leather ?? null);
          this.world.scene.add(model.object);
          let jockey: JockeyInstance | null = null;
          let rider: JockeyAnimator | null = null;
          let rig: JockeyRig | null = null;
          if (jockeyModel) {
            jockey = instantiateJockey(jockeyModel, silksOf(r.entry.jockey));
            rider = new JockeyAnimator(model, jockey);
          } else {
            rig = new JockeyRig(this.kit.jockey, hashColor(r.entry.jockey.id), cloth);
            model.bones.get('saddle')!.add(rig.root);
          }
          model.object.traverse((o) => {
            o.castShadow = gfx.shadows;
          });
          const h: SceneHorse = { model, animator: new HorseAnimator(model.object, clips, model.bones), jockey, rider, rig, lastSpeed: 0, frame: i, lastShows: 0, sinceShow: Infinity, sinceFinish: 0, lastInput: null };
          return h;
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

  /** 見回し: turn the view away from the front (radians; yaw positive = left). */
  setLook(yaw: number, pitch: number): void {
    this.cameras.setLook(yaw, pitch);
  }

  /** Update every rig and the camera for this frame. */
  update(alpha: number, dt: number): void {
    this.gate.update(this.race.elapsed);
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
        const fall = this.race.fallInfo(i);
        h.model.object.rotation.order = 'YXZ';
        if (fall) {
          // 落馬: the horse pitches forward, rolls onto its side and slides to a stop
          const t = fall.t;
          const slide = fall.speed * 0.9 * (1 - Math.exp(-t / 0.9));
          const side = Math.min(1, t / 0.7);
          const nose = Math.sin(Math.min(1, t / 0.45) * Math.PI) * 0.5;
          h.model.object.position.set(s.x + Math.cos(s.heading) * slide, s.y + 0.55 * side, s.z - Math.sin(s.heading) * slide);
          h.model.object.rotation.z = -nose;
          h.model.object.rotation.x = side * (Math.PI / 2 - 0.12) * (1 + 0.08 * Math.sin(t * 9) * Math.exp(-t * 3));
        } else {
          h.model.object.rotation.x = 0;
          h.model.object.rotation.z = 0;
        }
        const accel = dt > 0 ? (s.speed - h.lastSpeed) / dt : 0;
        h.lastSpeed = s.speed;
        if (rv.showWhips > h.lastShows) h.sinceShow = 0;
        else h.sinceShow += dt;
        h.lastShows = rv.showWhips;
        const runner = this.race.runners[i]!;
        if (runner.finished) h.sinceFinish += dt;
        const detail = dist < this.gfx.lodDetailDistance || i === this.focus;
        // distant horses animate every third frame (LOD); the focus horse always
        if (near || h.frame++ % 3 === 0) {
          h.animator.update({ gait: s.gait, speed: s.speed, phase: s.phase, strideLength: s.strideLength, fatigue: s.fatigue, composure: s.composure, push: rv.push, sinceWhip: this.sinceWhip[i]!, accel });
          if (h.rider) {
            const input: RiderAnimInput = {
              gait: s.gait,
              speed: s.speed,
              phase: s.phase,
              fatigue: s.fatigue,
              composure: s.composure,
              push: rv.push,
              restrain: rv.restrain,
              posture: rv.posture,
              sinceWhip: this.sinceWhip[i]!,
              whipSide: rv.whipSide,
              sinceShowWhip: h.sinceShow,
              accel,
              lateralAccel: sign * s.speed * s.speed * curvature,
              finished: runner.finished,
              sinceFinish: h.sinceFinish,
              won: runner.finished && this.race.rankOf(i) === 1,
              remaining: Math.max(0, this.race.setup.distance - state.courseProgress),
            };
            h.rider.update(input);
            h.lastInput = input;
          }
          h.rig?.apply(pose.jockey);
        }
        if (h.jockey) {
          h.jockey.body.visible = detail;
          h.jockey.lod1.visible = !detail;
        }
        if (h.model.lod1) {
          h.model.body.visible = detail;
          h.model.lod1.visible = !detail;
        }
        if (h.rig) h.rig.detail.visible = detail;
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
    const rider = this.riderView(dt);
    const broadcastPoint = this.broadcastPoint(order[0]!.p);
    this.cameras.update(
      {
        ...(rider ? { rider } : {}),
        ...(broadcastPoint ? { broadcastPoint } : {}),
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
    this.rain?.update(this.cameras.camera.position, dt);
    this.lighting.follow(focusSnap.x, focusSnap.y, focusSnap.z);
    this.instancer.sync(this.rigs);
  }

  /**
   * The 判定写真 camera: on the finish line's plane, in the infield just inside the inner rail (the outside is full of
   * stands and rails), looking straight across the track, so that anything on the line is in the middle column of the
   * picture and a nose past it is to one side.
   */
  photoPose(): { position: Vec3; target: Vec3; fov: number } {
    const f = this.finish;
    const w = this.race.course.width;
    const l = Math.hypot(f.outward.x, f.outward.z) || 1;
    const o = { x: f.outward.x / l, z: f.outward.z / l };
    return {
      position: { x: f.x - o.x * 7, y: f.y + 1.9, z: f.z - o.z * 7 },
      target: { x: f.x + o.x * (w / 2), y: f.y + 1.4, z: f.z + o.z * (w / 2) },
      fov: 34,
    };
  }

  /** At a JRA venue: the gantry on the venue's own stands, while the leader is in front of them. */
  private venueGantry(progress: number): Vec3 | null {
    const v = this.venue!;
    const main = v.main;
    const goal = frameAt(main, main.data.finishLine, 0);
    const p = this.race.course.worldPose(progress, 0).position;
    const along = (p.x - goal.pos.x) * goal.fwd.x + (p.z - goal.pos.z) * goal.fwd.z;
    const across = (p.x - goal.pos.x) * goal.out.x + (p.z - goal.pos.z) * goal.out.z;
    // only along the home straight (not the back straight across the infield)
    if (across < -80) return null;
    for (const st of v.facilities.stands) {
      if (along < st.from - 90 || along > st.to + 20) continue;
      const a = Math.min(st.to, Math.max(st.from, along));
      // hung in front of the stand (its end walls and columns stay behind the camera)
      const fr = frameAt(main, main.data.finishLine + a, main.width + (st.setback ?? 12) - 3);
      return { x: fr.pos.x, y: fr.pos.y + st.height * 0.55, z: fr.pos.z };
    }
    return null;
  }

  /** The TV gantry under the grandstand roof while the leaders pass the stand (the usual far-outside camera would be inside it). */
  private broadcastPoint(progress: number): Vec3 | null {
    if (this.venue) return this.venueGantry(progress);
    const rc = this.race.course;
    const span = standSpan(rc);
    const L = rc.geometry.length;
    const s = rc.loopS(progress);
    const rel = (x: number) => ((((x - span.s0) % L) + L) % L);
    if (rel(s) > span.s1 - span.s0 + 90 && rel(s) < L - 100) return null;
    const along = Math.min(span.s1 - span.s0, Math.max(0, rel(s) < L / 2 ? rel(s) : 0));
    const fr = frameAt(rc, span.s0 + along, span.lane + 9);
    return { x: fr.pos.x, y: fr.pos.y + 23, z: fr.pos.z };
  }

  /** Head and eyes of the focus jockey (production model), for the 騎手追従 and 騎手視点 cameras. */
  riderView(dt = 0): { eye: Vec3; head: Vec3; forward: Vec3; up: Vec3 } | null {
    const h = this.horses[this.focus];
    if (!h?.jockey) return null;
    const head = h.jockey.bones.get('head')!;
    head.updateWorldMatrix(true, false);
    const base = h.model.object.position;
    const hp = new Vector3().setFromMatrixPosition(head.matrixWorld).sub(base);
    // view point: a helmet camera at the front of the helmet top (in the head's own frame), so
    // the view clears the horse's ears even in the deepest crouch
    const eye = new Vector3(0.09, 0.22, 0).applyMatrix4(head.matrixWorld).sub(base);
    // Smooth the head relative to the horse (not in world space): the stride bob and pumping are
    // damped, but the camera never trails a fast horse.
    if (!this.headOffset || this.headFocus !== this.focus || dt <= 0) {
      this.headOffset = hp.clone();
      this.eyeOffset = eye.clone();
      this.headFocus = this.focus;
    } else {
      this.headOffset.lerp(hp, 1 - Math.exp(-dt / 0.18));
      this.eyeOffset!.lerp(eye, 1 - Math.exp(-dt / 0.06));
    }
    const saddle = h.model.bones.get('saddle')!.matrixWorld;
    const f = new Vector3().setFromMatrixColumn(saddle, 0).normalize();
    const u = new Vector3().setFromMatrixColumn(saddle, 1).normalize();
    const v3 = (v: Vector3): Vec3 => ({ x: v.x + base.x, y: v.y + base.y, z: v.z + base.z });
    return { eye: v3(this.eyeOffset!), head: v3(this.headOffset), forward: { x: f.x, y: f.y, z: f.z }, up: { x: u.x, y: u.y, z: u.z } };
  }
  private headOffset: Vector3 | null = null;
  private eyeOffset: Vector3 | null = null;
  private headFocus = -1;

  dispose(): void {
    this.rain?.dispose();
    for (const h of this.horses) h.jockey?.material.dispose();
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
    private readonly jockeyModel: Group | null = null,
    private readonly env: EnvTextures | null = null,
    private readonly venue: VenueContext | null = null,
  ) {
    this.gl = new WebGLRenderer({ canvas, antialias: gfx.antialias, powerPreference: 'high-performance' });
    this.gl.setPixelRatio(Math.min(window.devicePixelRatio || 1, gfx.pixelRatioCap));
    this.gl.shadowMap.enabled = gfx.shadows;
    this.gl.shadowMap.type = PCFSoftShadowMap;
    // filmic tone mapping: bright sky and sunlit coats without clipping to flat colour
    this.gl.toneMapping = ACESFilmicToneMapping;
    this.gl.toneMappingExposure = 1.0;
    if (env && gfx.envLighting) {
      const pm = new PMREMGenerator(this.gl);
      this.envMap = pm.fromEquirectangular(env.hdr).texture;
      pm.dispose();
    }
    this.view = new RaceScene(race, snapshots, gfx, focus, canvas.clientWidth / Math.max(1, canvas.clientHeight), horseModel, jockeyModel, env, venue);
    this.view.lighting.setEnvironment(this.envMap);
    this.resize();
  }

  private readonly envMap: Texture | null = null;

  /** Swap in another race (e.g. replay seek) while keeping the WebGL context. */
  setRace(race: RaceManager, snapshots: SnapshotBuffer, focus = 0): void {
    const mode = this.view.cameras.mode;
    this.view.dispose();
    this.view = new RaceScene(race, snapshots, this.gfx, focus, this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight), this.horseModel, this.jockeyModel, this.env, this.venue);
    this.view.lighting.setEnvironment(this.envMap);
    this.view.setCameraMode(mode);
    this.resize();
  }

  setLook(yaw: number, pitch: number): void {
    this.view.setLook(yaw, pitch);
  }

  resize(): void {
    const w = this.canvas.clientWidth || this.canvas.width;
    const h = this.canvas.clientHeight || this.canvas.height;
    this.gl.setSize(w, h, false);
    this.view.cameras.setAspect(w / Math.max(1, h));
  }

  /**
   * The 判定写真: the field `alpha` of the way through the last tick, seen from the finish post across the track, as a
   * JPEG data URL (null if the browser cannot make one). The next ordinary frame puts the cameras back.
   */
  photoFinishShot(alpha: number): string | null {
    try {
      const v = this.view;
      v.update(alpha, 0);
      const cam = v.cameras.camera;
      const pose = v.photoPose();
      cam.position.set(pose.position.x, pose.position.y, pose.position.z);
      cam.lookAt(pose.target.x, pose.target.y, pose.target.z);
      cam.fov = pose.fov;
      cam.updateProjectionMatrix();
      this.gl.render(v.world.scene, cam);
      return this.canvas.toDataURL('image/jpeg', 0.9);
    } catch {
      return null;
    }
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
    this.envMap?.dispose();
    this.gl.dispose();
  }
}
