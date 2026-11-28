import { BufferAttribute, Group, Mesh, PlaneGeometry, Scene, type MeshStandardMaterial } from 'three';
import type { GraphicsConfig } from '../config/GraphicsConfig';
import type { RaceCourse } from '../racing/RaceCourse';
import type { EnvTextures } from './environment/EnvAssets';
import { GOING_WETNESS, SURFACE_TILE, courseStrip, pathStrip, setWetness, surfaceMaterial } from './environment/Surfaces';
import { pondShapes, type VenueContext } from './environment/Facilities';
import { buildVenue, courseBounds, disposeTree, groundHeight, innerCourse } from './environment/Venue';

/**
 * Builds the static course scene from course data (spec §10, Phase 8-4): the
 * race track (turf or dirt, textured), the second course of the venue, the
 * lawns, rails, furlong poles, finish post, grandstand with crowd, screen,
 * trees and hills.
 */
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
    this.buildGround();
    this.applyWetness();
    for (const o of buildVenue(raceCourse, { crowd: cfg.crowd, trees: cfg.trees, step: Math.max(2, cfg.courseStep / 1.5), venue })) this.course.add(o);
  }

  private buildTrack(): void {
    const rc = this.raceCourse;
    const kind = rc.surface === 'turf' ? 'turf' : 'dirt';
    const geo = courseStrip(rc, -0.5, rc.width + 0.5, this.cfg.courseStep, 0.01, SURFACE_TILE[kind]);
    this.trackVertexCount = geo.getAttribute('position').count;
    const mesh = new Mesh(geo, surfaceMaterial(kind, this.env, this.cfg.surfaceDetail));
    mesh.receiveShadow = true;
    mesh.name = 'track';
    this.course.add(mesh);
    if (rc.chute) {
      // the pocket the race starts from, up to (and a little over) the junction
      const g = pathStrip(rc, 0, rc.chute.pre + this.cfg.courseStep, -0.5, rc.width + 0.5, this.cfg.courseStep, 0.012, SURFACE_TILE[kind]);
      const pm = new Mesh(g, surfaceMaterial(kind, this.env, this.cfg.surfaceDetail));
      pm.receiveShadow = true;
      pm.name = 'pocket';
      this.course.add(pm);
    }
    // the venue's other courses (turf and dirt, inner and outer loops), each on its own surface
    for (const o of this.venue?.others ?? []) {
      const k = o.surface === 'turf' ? 'turf' : 'dirt';
      const og = courseStrip(o, -0.5, o.width + 0.5, this.cfg.courseStep * 1.5, 0.006, SURFACE_TILE[k]);
      const om = new Mesh(og, surfaceMaterial(k, this.env, this.cfg.surfaceDetail));
      om.receiveShadow = true;
      om.name = `course-${o.data.id}`;
      this.course.add(om);
    }
    const inner = this.venue ? null : innerCourse(rc);
    if (inner) {
      const g2 = courseStrip(rc, inner.lane0, inner.lane1, this.cfg.courseStep, 0.008, SURFACE_TILE[inner.surface]);
      const m2 = new Mesh(g2, surfaceMaterial(inner.surface, this.env, this.cfg.surfaceDetail));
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
    const n = Math.min(400, Math.ceil(size / 10));
    const geo = new PlaneGeometry(size, size, n, n);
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
    const ground = new Mesh(geo, surfaceMaterial('ground', this.env, this.cfg.surfaceDetail));
    ground.receiveShadow = true;
    ground.name = 'ground';
    this.course.add(ground);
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
