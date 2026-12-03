import type { Going, Grass, Surface, Vector3 } from '../core/Types';
import { jumpLoopPositions } from './Jumps';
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
  /** A straight course (新潟 直線1000m): an open path, not a loop. */
  open?: boolean;
  /** 障害: the course is run as a steeplechase, with obstacles on its straights (see Jumps.ts). */
  jump?: boolean;
  /** Official width range (m), for drawing; `width` (the racing width) is its narrowest value. */
  widthRange?: [number, number];
  /** Pockets (引き込み線): open paths that join the loop at `joinS`, drawn from their start to the junction. */
  chutes?: {
    id: string;
    joinS: number;
    segments: TrackSegment[];
    /** Heights along the pocket (s from its start); default: level at the junction's height. */
    elevation?: { s: number; h: number }[];
    /** The ground the pocket is laid with when it differs from the course's (a dirt course starting from turf). */
    surface?: Surface;
  }[];
  /** Official start distances; a start from a pocket names it. */
  starts?: { distance: number; chute?: string }[];
  /**
   * Course-plane pose of the rail line at s = 0 (default: origin, heading 0). Lets courses
   * of one venue share a plane: a B–D course starts `offset` metres outside the A course.
   */
  origin?: { x: number; y: number; heading: number };
  /** Turf courses: the grass (Phase 9-6; default 野芝). */
  grass?: Grass;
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

/** A pocket in use for this race: its geometry, where the race starts on it and how it sits on the course plane. */
interface ActiveChute {
  geometry: TrackGeometry;
  /** Distance from the start to the junction (m). */
  pre: number;
  joinS: number;
  /** Rotation and translation from the pocket's own frame to the course plane. */
  rot: number;
  tx: number;
  ty: number;
  elevation?: { s: number; h: number }[];
  /** The ground the pocket is laid with, when it is not the course's own. */
  surface?: Surface;
}

/** A course set up for one race: geometry + elevation + going + distance. */
export class RaceCourse {
  readonly geometry: TrackGeometry;
  readonly startLoopS: number;
  /** 障害: loop coordinates of the obstacles (empty unless the course is run as a steeplechase). */
  readonly jumpS: number[];
  /** The pocket the race starts from, if any. */
  readonly chute: ActiveChute | null = null;
  private readonly elev: { s: number; h: number }[];

  constructor(
    readonly data: CourseData,
    readonly distance: number,
    readonly going: Going,
  ) {
    if (!(distance > 0)) throw new Error('RaceCourse: distance must be > 0');
    this.geometry = new TrackGeometry(data.segments, data.direction, { open: data.open ?? false, origin: data.origin });
    if (!data.open && !this.geometry.isClosed()) {
      throw new Error(
        `RaceCourse "${data.id}": layout is not closed (gap ${this.geometry.closureError.toFixed(2)} m)`,
      );
    }
    const L = this.geometry.length;
    if (data.finishLine >= L) throw new Error(`RaceCourse "${data.id}": finishLine beyond loop length ${L.toFixed(1)}`);
    this.elev = [...data.elevation].sort((a, b) => a.s - b.s);
    for (const p of this.elev) {
      if (data.open ? p.s > L + 1e-6 : p.s >= L) throw new Error(`RaceCourse "${data.id}": elevation point s=${p.s} beyond loop length`);
    }
    const start = data.starts?.find((x) => x.distance === distance);
    let pocket: ActiveChute | null = null;
    if (start?.chute) {
      const c = data.chutes?.find((x) => x.id === start.chute);
      if (!c) throw new Error(`RaceCourse "${data.id}": unknown pocket ${start.chute}`);
      const g = new TrackGeometry(c.segments, data.direction, { open: true });
      const onLoop = mod(data.finishLine - c.joinS, L);
      // a race of more than a lap runs the loop again before the goal
      let pre = distance - onLoop;
      // (a B–D course's longer lap can move a pocket start just onto the loop: up to 2π × the rail
      // offset per lap run)
      const ONTO_LOOP = 60 * (1 + Math.floor(distance / L));
      while (pre > g.length + 1e-6 && pre - L > -ONTO_LOOP) pre -= L;
      if (!(pre <= g.length + 1e-6 && pre > -ONTO_LOOP)) throw new Error(`RaceCourse "${data.id}": ${distance} m does not start on pocket ${c.id}`);
      // pre ≤ 0: on this course the distance fits on the loop, just after the junction
      if (pre > 0) {
        // place the pocket so that its end meets the loop at the junction, heading on
        const end = g.pose2D(g.length, 0);
        const j = this.geometry.pose2D(c.joinS, 0);
        const rot = j.heading - end.heading;
        const cr = Math.cos(rot);
        const sr = Math.sin(rot);
        pocket = {
          geometry: g,
          pre,
          joinS: c.joinS,
          rot,
          tx: j.x - (cr * end.x - sr * end.y),
          ty: j.y - (sr * end.x + cr * end.y),
          ...(c.elevation ? { elevation: [...c.elevation].sort((p, q) => p.s - q.s) } : {}),
          ...(c.surface ? { surface: c.surface } : {}),
        };
      }
    }
    if (pocket) {
      this.chute = pocket;
      this.startLoopS = mod(pocket.joinS - pocket.pre, L);
    } else if (data.open) {
      if (distance > data.finishLine + 1e-6) throw new Error(`RaceCourse "${data.id}": ${distance} m is longer than the straight course`);
      this.startLoopS = data.finishLine - distance;
    } else {
      this.startLoopS = mod(data.finishLine - distance, L);
    }
    this.jumpS = data.jump && !data.open ? jumpLoopPositions(this.geometry, data.finishLine) : [];
  }

  /** Is the race still on the pocket at this progress? */
  private onChute(progress: number): boolean {
    return this.chute !== null && progress < this.chute.pre;
  }

  /** Height on the pocket at progress (before the junction). */
  private chuteElevation(progress: number): number {
    const c = this.chute!;
    const pts = c.elevation;
    if (!pts) return this.elevationAt(c.joinS);
    const s = c.geometry.length - c.pre + progress;
    if (s <= pts[0]!.s) return pts[0]!.h;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i]!;
      const b = pts[i + 1]!;
      if (s <= b.s) return b.s - a.s <= 0 ? b.h : a.h + ((b.h - a.h) * (s - a.s)) / (b.s - a.s);
    }
    return pts[pts.length - 1]!.h;
  }

  /** Course-plane pose on the pocket (progress before the junction). */
  private chutePose(progress: number, lane: number): { x: number; y: number; heading: number } {
    const c = this.chute!;
    const p = c.geometry.pose2D(c.geometry.length - c.pre + progress, lane);
    const cr = Math.cos(c.rot);
    const sr = Math.sin(c.rot);
    return { x: cr * p.x - sr * p.y + c.tx, y: sr * p.x + cr * p.y + c.ty, heading: p.heading + c.rot };
  }

  get surface(): Surface {
    return this.data.surface;
  }

  get width(): number {
    return this.data.width;
  }

  /** Loop coordinate for a race progress value. */
  loopS(progress: number): number {
    if (this.chute && progress >= this.chute.pre) return mod(this.chute.joinS + progress - this.chute.pre, this.geometry.length);
    return this.geometry.wrap(this.startLoopS + progress);
  }

  elevationAt(loopS: number): number {
    const pts = this.elev;
    if (pts.length === 1) return pts[0]!.h;
    const L = this.geometry.length;
    const first = pts[0]!;
    // Periodic profile: append the first point one lap later, shift s into [first.s, first.s + L).
    if (this.data.open) {
      // a straight course: not periodic
      const s = Math.min(L, Math.max(0, loopS));
      if (s <= first.s) return first.h;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i]!;
        const b = pts[i + 1]!;
        if (s <= b.s) return b.s - a.s <= 0 ? b.h : a.h + ((b.h - a.h) * (s - a.s)) / (b.s - a.s);
      }
      return pts[pts.length - 1]!.h;
    }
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
    if (this.onChute(progress)) {
      // on the pocket: its own curvature and heights (level at the junction's height if none)
      const c = this.chute!;
      const t = c.geometry.sample(c.geometry.length - c.pre + progress);
      return {
        curvature: t.railRadius === null ? 0 : 1 / (t.railRadius + lane),
        railRadius: t.railRadius,
        grade: c.elevation ? (this.chuteElevation(progress + 1) - this.chuteElevation(progress - 1)) / 2 : 0,
        elevation: this.chuteElevation(progress),
        segmentType: t.segmentType,
      };
    }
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
    if (this.onChute(progress)) {
      const p = this.chutePose(progress, lane);
      return { position: { x: p.x, y: this.chuteElevation(progress), z: -p.y }, heading: mod(p.heading, Math.PI * 2) };
    }
    const s = this.loopS(progress);
    return this.geometry.pose(s, lane, this.elevationAt(s));
  }
}
