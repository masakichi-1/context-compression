import { BufferAttribute, Group, Mesh, PlaneGeometry, Scene, type MeshStandardMaterial } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { GraphicsConfig } from '../config/GraphicsConfig';
import type { RaceCourse } from '../racing/RaceCourse';
import type { EnvTextures } from './environment/EnvAssets';
import { GOING_WETNESS, SURFACE_TILE, courseStrip, pathStrip, setWetness, surfaceMaterial } from './environment/Surfaces';
import { buildObstacles } from './environment/Obstacles';
import { pondShapes, type VenueContext } from './environment/Facilities';
import { buildVenue, courseBounds, disposeTree, groundHeight, innerCourse } from './environment/Venue';

/**
 * Builds the static course scene from course data (spec §10, Phase 8-4): the
 * race track (turf or dirt, textured), the second course of the venue, the
 * lawns, rails, furlong poles, finish post, grandstand with crowd, screen,
 * trees and hills.
 */
/** Heights (m) above the ground of the surfaces, from the bottom: the venue's other courses, the inner course, the track, the start pocket. */
const Y_OTHER = 0.02;
const Y_INNER = 0.03;
const Y_TRACK = 0.045;
const Y_POCKET = 0.06;

export class SceneManager {
  readonly scene = new Scene();
  readonly course: Group;
  /** Number of track vertices (for tests / perf budget). */
  trackVertexCount = 0;

  constructor(
    readonly raceCourse: RaceCourse,
    private readonly cfg: GraphicsConfig,
    private readonly env: EnvTextures | null = null,
    /** The JRA venue (Phase 9-5): the other courses are drawn too, and its own facilities. */
    private readonly venue: VenueContext | null = null,
  ) {
    this.course = new Group();
    this.course.name = 'course';
    this.scene.add(this.course);
    this.buildTrack();
    if (raceCourse.jumpS.length > 0) this.course.add(buildObstacles(raceCourse));
    this.buildGround();
    this.applyWetness();
    for (const o of buildVenue(raceCourse, { crowd: cfg.crowd, trees: cfg.trees, step: Math.max(2, cfg.courseStep / 1.5), venue, textures: this.env?.venue ?? null })) this.course.add(o);
  }

  /**
   * The surfaces lie on the ground one above the other. A few millimetres between them is less than the depth buffer can
   * tell apart at a hundred metres, so a turf course or the grass of the ground showed through the dirt in specks. They are
   * kept centimetres apart, and each is also pulled toward the camera by an amount that grows with its rank (the track
   * and its pocket on top), so the one that should be seen always wins.
   */
  private static lift<T extends MeshStandardMaterial>(m: T, rank: number): T {
    m.polygonOffset = true;
    m.polygonOffsetFactor = -rank;
    m.polygonOffsetUnits = -rank * 2;
    return m;
  }

  private buildTrack(): void {
    const rc = this.raceCourse;
    const kind = rc.surface === 'turf' ? 'turf' : 'dirt';
    const geo = courseStrip(rc, -0.5, rc.width + 0.5, this.cfg.courseStep, Y_TRACK, SURFACE_TILE[kind]);
    this.trackVertexCount = geo.getAttribute('position').count;
    const mesh = new Mesh(geo, SceneManager.lift(surfaceMaterial(kind, this.env, this.cfg.surfaceDetail, [-0.5, rc.width + 0.5]), 4));
    mesh.receiveShadow = true;
    mesh.name = 'track';
    this.course.add(mesh);
    if (rc.chute) {
      // the pocket the race starts from, up to (and a little over) the junction
      // (a dirt course may start from turf: the pocket is turf up to the junction, then the dirt begins)
      const pk = rc.chute.surface ? (rc.chute.surface === 'turf' ? 'turf' : 'dirt') : kind;
      const g = pathStrip(rc, 0, rc.chute.pre + this.cfg.courseStep, -0.5, rc.width + 0.5, this.cfg.courseStep, Y_POCKET, SURFACE_TILE[pk]);
      const pm = new Mesh(g, SceneManager.lift(surfaceMaterial(pk, this.env, this.cfg.surfaceDetail), 5));
      pm.receiveShadow = true;
      pm.name = 'pocket';
      this.course.add(pm);
    }
    // the venue's other courses (turf and dirt, inner and outer loops), each on its own surface
    for (const o of this.venue?.others ?? []) {
      const k = o.surface === 'turf' ? 'turf' : 'dirt';
      const og = courseStrip(o, -0.5, o.width + 0.5, this.cfg.courseStep * 1.5, Y_OTHER, SURFACE_TILE[k]);
      const om = new Mesh(og, SceneManager.lift(surfaceMaterial(k, this.env, this.cfg.surfaceDetail, [-0.5, o.width + 0.5]), 2));
      om.receiveShadow = true;
      om.name = `course-${o.data.id}`;
      this.course.add(om);
    }
    const inner = this.venue ? null : innerCourse(rc);
    if (inner) {
      const g2 = courseStrip(rc, inner.lane0, inner.lane1, this.cfg.courseStep, Y_INNER, SURFACE_TILE[inner.surface]);
      const m2 = new Mesh(g2, SceneManager.lift(surfaceMaterial(inner.surface, this.env, this.cfg.surfaceDetail, [inner.lane0, inner.lane1]), 3));
      m2.receiveShadow = true;
      m2.name = 'innerCourse';
      this.course.add(m2);
    }
  }

  private buildGround(): void {
    const rc = this.raceCourse;
    const b = courseBounds(rc, this.venue?.others);
    const size = 2 * b.r + 2600;
    const heightAt = groundHeight(rc, this.venue?.others, this.venue ? pondShapes(this.venue) : []);
    // heights matter near the courses only (beyond ~160 m the field is level at its far
    // height): a 10 m grid there, and a flat frame out to the horizon (Phase 9-9: a third
    // of the triangles of the old whole-plane grid)
    const inner = 2 * b.r + 700;
    const n = Math.min(260, Math.ceil(inner / 10));
    const geo = new PlaneGeometry(inner, inner, n, n);
    geo.rotateX(-Math.PI / 2);
    geo.translate(b.cx, 0, b.cz);
    const pos = geo.getAttribute('position');
    // world-space uv (m / tile) so the texture keeps its scale on a plane this size
    const uv = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      pos.setY(i, heightAt(pos.getX(i), pos.getZ(i)));
      uv.set([pos.getX(i) / SURFACE_TILE.ground, pos.getZ(i) / SURFACE_TILE.ground], i * 2);
    }
    geo.setAttribute('uv', new BufferAttribute(uv, 2));
    geo.computeVertexNormals();
    const mat = surfaceMaterial('ground', this.env, this.cfg.surfaceDetail);
    const ground = new Mesh(geo, mat);
    ground.receiveShadow = true;
    ground.name = 'ground';
    this.course.add(ground);
    // the frame round it, level with the grid's edge
    const farY = heightAt(b.cx + inner / 2, b.cz + inner / 2);
    const h = inner / 2;
    const H = size / 2;
    const parts: PlaneGeometry[] = [];
    for (const [w, d, x, z] of [
      [2 * H, H - h, 0, (H + h) / 2],
      [2 * H, H - h, 0, -(H + h) / 2],
      [H - h, 2 * h, (H + h) / 2, 0],
      [H - h, 2 * h, -(H + h) / 2, 0],
    ] as const) {
      const p = new PlaneGeometry(w, d, 1, 1);
      p.rotateX(-Math.PI / 2);
      p.translate(b.cx + x, farY, b.cz + z);
      const pp = p.getAttribute('position');
      const pu = new Float32Array(pp.count * 2);
      for (let i = 0; i < pp.count; i++) pu.set([pp.getX(i) / SURFACE_TILE.ground, pp.getZ(i) / SURFACE_TILE.ground], i * 2);
      p.setAttribute('uv', new BufferAttribute(pu, 2));
      parts.push(p);
    }
    const far = new Mesh(mergeGeometries(parts), mat);
    far.receiveShadow = true;
    far.name = 'groundFar';
    this.course.add(far);
  }

  /** Wet-looking ground for the going (Phase 9-6): every surface material of the scene. */
  private applyWetness(): void {
    const wet = GOING_WETNESS[this.raceCourse.going];
    this.course.traverse((o) => {
      const m = (o as Mesh).material as MeshStandardMaterial | undefined;
      if (m && m.name?.startsWith('surface-')) setWetness(m, wet);
    });
  }

  dispose(): void {
    disposeTree(this.course);
  }
}
