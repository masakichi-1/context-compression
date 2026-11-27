import type { Vector3 } from '../core/Types';

export type TrackSegment =
  | { type: 'straight'; length: number }
  | { type: 'curve'; radius: number; angleDeg: number }
  /**
   * Transition (緩和曲線 / spiral curve, Phase 9): the curvature changes linearly from
   * 1/fromRadius to 1/toRadius over `length` (a clothoid); null radius = straight.
   */
  | {
      type: 'spiral';
      length: number;
      fromRadius: number | null;
      toRadius: number | null;
      /**
       * The line `offset` metres outside that clothoid (B–D courses, CourseVariants): the
       * exact parallel curve. Its length is length + offset × turning and its curvature
       * k/(1 + offset·k); `length` and the radii stay those of the base clothoid.
       */
      offset?: number;
    };

export type TrackDirection = 'left' | 'right';

interface Pose2D {
  x: number;
  y: number;
  heading: number;
}

interface BuiltSegment {
  seg: TrackSegment;
  start: number; // loop coordinate where this segment starts
  length: number;
  pose: Pose2D;
  /** Spirals: poses along the segment (rail line), integrated at build time, equally spaced. */
  table?: Pose2D[];
  /** Spirals: rail-line curvature at the table points. */
  kTable?: number[];
}

const SPIRAL_STEPS = 128;
const curv = (r: number | null) => (r === null ? 0 : 1 / r);

export interface TrackSample {
  segmentIndex: number;
  segmentType: TrackSegment['type'];
  /** Radius of the inner rail at this point, or null on a straight. */
  railRadius: number | null;
}

const TWO_PI = Math.PI * 2;

export function mod(a: number, n: number): number {
  return ((a % n) + n) % n;
}

/**
 * Inner-rail reference line built from straights, constant-radius curves and transition
 * spirals (clothoids, Phase 9) whose curvature changes linearly with distance.
 *
 * Coordinates: course plane (x, y) with left turns counter-clockwise.
 * World mapping (right-handed, Y up): world.x = x, world.z = −y, world.y = elevation.
 * So seen from above a left-handed course runs counter-clockwise, and a
 * horse's world yaw (rotation about +Y, forward = +X) equals its heading.
 * `lane` (offset d) is measured from the inner rail towards the outside.
 */
export class TrackGeometry {
  readonly length: number;
  private readonly built: BuiltSegment[] = [];
  private readonly sigma: 1 | -1;
  readonly closureError: number;
  /** End minus start of the rail line (course plane x, y) and heading difference (rad, wrapped). */
  readonly closure: { dx: number; dy: number; dHeading: number };

  /** An open path (a straight course or a pocket): coordinates are clamped instead of wrapping. */
  readonly open: boolean;

  constructor(
    segments: readonly TrackSegment[],
    readonly direction: TrackDirection,
    opts: { open?: boolean; origin?: Pose2D } = {},
  ) {
    this.open = opts.open ?? false;
    if (segments.length === 0) throw new Error('TrackGeometry: no segments');
    this.sigma = direction === 'left' ? 1 : -1;
    let pose: Pose2D = opts.origin ? { ...opts.origin } : { x: 0, y: 0, heading: 0 };
    let s = 0;
    for (const seg of segments) {
      let length = seg.type === 'curve' ? (seg.radius * seg.angleDeg * Math.PI) / 180 : seg.length;
      if (!(length > 0)) throw new Error('TrackGeometry: segment length must be > 0');
      const b: BuiltSegment = { seg, start: s, length, pose };
      if (seg.type === 'spiral') {
        const sp = this.integrateSpiral(pose, seg.length, curv(seg.fromRadius), curv(seg.toRadius), seg.offset ?? 0);
        b.table = sp.table;
        b.kTable = sp.k;
        b.length = length = sp.length;
      }
      this.built.push(b);
      pose = this.poseInSegment(this.built[this.built.length - 1]!, length);
      s += length;
    }
    this.length = s;
    const first = this.built[0]!.pose;
    this.closureError = Math.hypot(pose.x - first.x, pose.y - first.y);
    const dh = pose.heading - first.heading;
    this.closure = { dx: pose.x - first.x, dy: pose.y - first.y, dHeading: Math.atan2(Math.sin(dh), Math.cos(dh)) };
  }

  /** True if the end of the last segment returns to the start (a closed oval). */
  isClosed(tolerance = 0.5): boolean {
    return this.closureError <= tolerance;
  }

  private segmentAt(loopS: number): BuiltSegment {
    // Segments are few (< 20); linear scan is fine and branch-predictable.
    for (let i = this.built.length - 1; i >= 0; i--) {
      const b = this.built[i]!;
      if (loopS >= b.start) return b;
    }
    return this.built[0]!;
  }

  private inward(heading: number): { x: number; y: number } {
    // Left normal (-sin, cos); inside is left for a left-handed course.
    return { x: this.sigma * -Math.sin(heading), y: this.sigma * Math.cos(heading) };
  }

  /**
   * Rail-line poses along a clothoid (curvature k0 → k1 over base length L), or along the
   * line `o` metres outside it, midpoint-integrated in fine steps and resampled at equal
   * distances along the rail line.
   */
  private integrateSpiral(
    p0: Pose2D,
    L: number,
    k0: number,
    k1: number,
    o: number,
  ): { table: Pose2D[]; k: number[]; length: number } {
    const n = SPIRAL_STEPS * 8;
    const h = L / n;
    const headingAt = (t: number) => p0.heading + this.sigma * (k0 * t + ((k1 - k0) * t * t) / (2 * L));
    const kAt = (t: number) => k0 + ((k1 - k0) * t) / L;
    // base clothoid starts o metres inside the rail line
    const inn0 = this.inward(p0.heading);
    let bx = p0.x + inn0.x * o;
    let by = p0.y + inn0.y * o;
    const fx = [p0.x];
    const fy = [p0.y];
    const fs = [0];
    let along = 0;
    for (let i = 0; i < n; i++) {
      const hm = headingAt((i + 0.5) * h);
      bx += Math.cos(hm) * h;
      by += Math.sin(hm) * h;
      const inn = this.inward(headingAt((i + 1) * h));
      fx.push(bx - inn.x * o);
      fy.push(by - inn.y * o);
      along += h * (1 + o * kAt((i + 0.5) * h));
      fs.push(along);
    }
    const table: Pose2D[] = [];
    const k: number[] = [];
    let j = 0;
    for (let i = 0; i <= SPIRAL_STEPS; i++) {
      const target = (along * i) / SPIRAL_STEPS;
      while (j < n - 1 && fs[j + 1]! < target) j++;
      const u = fs[j + 1]! > fs[j]! ? Math.min(1, Math.max(0, (target - fs[j]!) / (fs[j + 1]! - fs[j]!))) : 0;
      const t = (j + u) * h;
      table.push({ x: fx[j]! + (fx[j + 1]! - fx[j]!) * u, y: fy[j]! + (fy[j + 1]! - fy[j]!) * u, heading: headingAt(t) });
      const kb = kAt(t);
      k.push(kb / (1 + o * kb));
    }
    return { table, k, length: along };
  }

  /** Curvature of the rail line at distance t into a segment (0 on a straight). */
  private railCurvature(b: BuiltSegment, t: number): number {
    const seg = b.seg;
    if (seg.type === 'straight') return 0;
    if (seg.type === 'curve') return 1 / seg.radius;
    const f = (Math.max(0, Math.min(b.length, t)) / b.length) * SPIRAL_STEPS;
    const i = Math.min(SPIRAL_STEPS - 1, Math.floor(f));
    return b.kTable![i]! + (b.kTable![i + 1]! - b.kTable![i]!) * (f - i);
  }

  private poseInSegment(b: BuiltSegment, t: number, d = 0): Pose2D {
    const { pose, seg } = b;
    if (seg.type === 'spiral') {
      const f = (Math.max(0, Math.min(b.length, t)) / b.length) * SPIRAL_STEPS;
      const i = Math.min(SPIRAL_STEPS - 1, Math.floor(f));
      const a = b.table![i]!;
      const c = b.table![i + 1]!;
      const u = f - i;
      const heading = a.heading + (c.heading - a.heading) * u;
      const inn = this.inward(heading);
      return { x: a.x + (c.x - a.x) * u - inn.x * d, y: a.y + (c.y - a.y) * u - inn.y * d, heading };
    }
    if (seg.type === 'straight') {
      const inn = this.inward(pose.heading);
      return {
        x: pose.x + Math.cos(pose.heading) * t - inn.x * d,
        y: pose.y + Math.sin(pose.heading) * t - inn.y * d,
        heading: pose.heading,
      };
    }
    const inn0 = this.inward(pose.heading);
    const cx = pose.x + inn0.x * seg.radius;
    const cy = pose.y + inn0.y * seg.radius;
    const heading = pose.heading + (this.sigma * t) / seg.radius;
    const inn = this.inward(heading);
    const r = seg.radius + d;
    return { x: cx - inn.x * r, y: cy - inn.y * r, heading };
  }

  /** Coordinate on the path: wraps round a loop, clamped on an open path. */
  wrap(s: number): number {
    return this.open ? Math.min(this.length, Math.max(0, s)) : mod(s, this.length);
  }

  /** Course-plane pose (x, y, heading) at coordinate s and lane offset d. */
  pose2D(s: number, d: number): { x: number; y: number; heading: number } {
    const loopS = this.wrap(s);
    const b = this.segmentAt(loopS);
    return this.poseInSegment(b, loopS - b.start, d);
  }

  sample(s: number): TrackSample {
    const loopS = this.wrap(s);
    const b = this.segmentAt(loopS);
    const k = this.railCurvature(b, loopS - b.start);
    return {
      segmentIndex: this.built.indexOf(b),
      segmentType: b.seg.type,
      railRadius: k > 1e-9 ? 1 / k : null,
    };
  }

  /** Curvature (1/m) of the path at lateral offset d from the rail. */
  curvature(s: number, d: number): number {
    const r = this.sample(s).railRadius;
    return r === null ? 0 : 1 / (r + d);
  }

  /** World pose at loop coordinate s and lane offset d (elevation supplied by caller). */
  pose(s: number, d: number, elevation = 0): { position: Vector3; heading: number } {
    const loopS = this.wrap(s);
    const b = this.segmentAt(loopS);
    const p = this.poseInSegment(b, loopS - b.start, d);
    return { position: { x: p.x, y: elevation, z: -p.y }, heading: mod(p.heading, TWO_PI) };
  }

  /** Remaining distance from loop coordinate s to the next point where a straight begins (0 on a straight). */
  segmentBoundaries(): { start: number; type: TrackSegment['type']; length: number }[] {
    return this.built.map((b) => ({ start: b.start, type: b.seg.type, length: b.length }));
  }
}
