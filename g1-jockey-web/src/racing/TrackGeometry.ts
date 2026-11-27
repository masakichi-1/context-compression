import type { Vector3 } from '../core/Types';

export type TrackSegment =
  | { type: 'straight'; length: number }
  | { type: 'curve'; radius: number; angleDeg: number };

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
}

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
 * Inner-rail reference line built from straights and constant-radius curves.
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

  constructor(
    segments: readonly TrackSegment[],
    readonly direction: TrackDirection,
  ) {
    if (segments.length === 0) throw new Error('TrackGeometry: no segments');
    this.sigma = direction === 'left' ? 1 : -1;
    let pose: Pose2D = { x: 0, y: 0, heading: 0 };
    let s = 0;
    for (const seg of segments) {
      const length = seg.type === 'straight' ? seg.length : (seg.radius * seg.angleDeg * Math.PI) / 180;
      if (!(length > 0)) throw new Error('TrackGeometry: segment length must be > 0');
      this.built.push({ seg, start: s, length, pose });
      pose = this.poseInSegment(this.built[this.built.length - 1]!, length);
      s += length;
    }
    this.length = s;
    const first = this.built[0]!.pose;
    this.closureError = Math.hypot(pose.x - first.x, pose.y - first.y);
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

  private poseInSegment(b: BuiltSegment, t: number, d = 0): Pose2D {
    const { pose, seg } = b;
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

  sample(s: number): TrackSample {
    const loopS = mod(s, this.length);
    const b = this.segmentAt(loopS);
    return {
      segmentIndex: this.built.indexOf(b),
      segmentType: b.seg.type,
      railRadius: b.seg.type === 'curve' ? b.seg.radius : null,
    };
  }

  /** Curvature (1/m) of the path at lateral offset d from the rail. */
  curvature(s: number, d: number): number {
    const r = this.sample(s).railRadius;
    return r === null ? 0 : 1 / (r + d);
  }

  /** World pose at loop coordinate s and lane offset d (elevation supplied by caller). */
  pose(s: number, d: number, elevation = 0): { position: Vector3; heading: number } {
    const loopS = mod(s, this.length);
    const b = this.segmentAt(loopS);
    const p = this.poseInSegment(b, loopS - b.start, d);
    return { position: { x: p.x, y: elevation, z: -p.y }, heading: mod(p.heading, TWO_PI) };
  }

  /** Remaining distance from loop coordinate s to the next point where a straight begins (0 on a straight). */
  segmentBoundaries(): { start: number; type: TrackSegment['type']; length: number }[] {
    return this.built.map((b) => ({ start: b.start, type: b.seg.type, length: b.length }));
  }
}
