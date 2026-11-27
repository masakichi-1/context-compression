import type { Going, Surface, Vector3 } from '../core/Types';
import { TrackGeometry, mod, type TrackDirection, type TrackSegment } from './TrackGeometry';

/** Course data as stored in public/data/courses/*.json (spec §10). */
export interface CourseData {
  id: string;
  name: string;
  dataStatus: 'sample' | 'content';
  surface: Surface;
  direction: TrackDirection;
  /** Track width (m) from inner to outer rail. */
  width: number;
  /** Inner-rail layout, starting at loop coordinate 0. */
  segments: TrackSegment[];
  /** Elevation profile points on loop coordinate s (m); linearly interpolated, periodic. */
  elevation: { s: number; h: number }[];
  /** Loop coordinate of the finish post. */
  finishLine: number;
  /** Informational: length of the home straight (m). */
  homeStraightLength: number;
}

export interface CourseSample {
  /** Curvature (1/m) of the path at the given lane. */
  curvature: number;
  /** Inner-rail radius or null on straights. */
  railRadius: number | null;
  /** Gradient dh/ds (rise over run). */
  grade: number;
  elevation: number;
  segmentType: TrackSegment['type'];
}

/** A course set up for one race: geometry + elevation + going + distance. */
export class RaceCourse {
  readonly geometry: TrackGeometry;
  readonly startLoopS: number;
  private readonly elev: { s: number; h: number }[];

  constructor(
    readonly data: CourseData,
    readonly distance: number,
    readonly going: Going,
  ) {
    if (!(distance > 0)) throw new Error('RaceCourse: distance must be > 0');
    this.geometry = new TrackGeometry(data.segments, data.direction);
    if (!this.geometry.isClosed()) {
      throw new Error(
        `RaceCourse "${data.id}": layout is not closed (gap ${this.geometry.closureError.toFixed(2)} m)`,
      );
    }
    const L = this.geometry.length;
    if (data.finishLine >= L) throw new Error(`RaceCourse "${data.id}": finishLine beyond loop length ${L.toFixed(1)}`);
    this.elev = [...data.elevation].sort((a, b) => a.s - b.s);
    for (const p of this.elev) {
      if (p.s >= L) throw new Error(`RaceCourse "${data.id}": elevation point s=${p.s} beyond loop length`);
    }
    this.startLoopS = mod(data.finishLine - distance, L);
  }

  get surface(): Surface {
    return this.data.surface;
  }

  get width(): number {
    return this.data.width;
  }

  /** Loop coordinate for a race progress value. */
  loopS(progress: number): number {
    return mod(this.startLoopS + progress, this.geometry.length);
  }

  elevationAt(loopS: number): number {
    const pts = this.elev;
    if (pts.length === 1) return pts[0]!.h;
    const L = this.geometry.length;
    const first = pts[0]!;
    // Periodic profile: append the first point one lap later, shift s into [first.s, first.s + L).
    let s = mod(loopS, L);
    if (s < first.s) s += L;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]!;
      const b = i + 1 < pts.length ? pts[i + 1]! : { s: first.s + L, h: first.h };
      if (s <= b.s) {
        const span = b.s - a.s;
        return span <= 0 ? b.h : a.h + ((b.h - a.h) * (s - a.s)) / span;
      }
    }
    return first.h;
  }

  sample(progress: number, lane: number): CourseSample {
    const s = this.loopS(progress);
    const t = this.geometry.sample(s);
    const ds = 1;
    const grade = (this.elevationAt(s + ds) - this.elevationAt(s - ds)) / (2 * ds);
    return {
      curvature: t.railRadius === null ? 0 : 1 / (t.railRadius + lane),
      railRadius: t.railRadius,
      grade,
      elevation: this.elevationAt(s),
      segmentType: t.segmentType,
    };
  }

  worldPose(progress: number, lane: number): { position: Vector3; heading: number } {
    const s = this.loopS(progress);
    return this.geometry.pose(s, lane, this.elevationAt(s));
  }
}
