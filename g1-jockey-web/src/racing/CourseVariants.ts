import type { CourseData } from './RaceCourse';
import { TrackGeometry, type TrackSegment } from './TrackGeometry';

/**
 * A–D courses (Phase 9-1): JRA moves the temporary inner rail (仮柵) outwards by a few
 * metres; the course then runs on a line parallel to the A course's rail. The lap grows by
 * 2π·offset (e.g. 東京 B − A = 18.8 m ≈ 2π·3 m) and the width shrinks by the offset.
 *
 * Built exactly from the A course: straights keep their length, arcs get radius + offset,
 * spirals become the exact parallel line `offset` metres outside (TrackGeometry). Positions
 * given along the A course (finish line, elevation points, pocket junctions) move by
 * offset × the turning done before them.
 */
export function offsetSegments(segments: readonly TrackSegment[], offset: number): TrackSegment[] {
  return segments.map((seg) => {
    if (seg.type === 'straight') return seg;
    if (seg.type === 'curve') return { ...seg, radius: seg.radius + offset };
    return { ...seg, offset: (seg.offset ?? 0) + offset };
  });
}

/** Turning (rad) done along the A course up to coordinate s. */
function turningBefore(segments: readonly TrackSegment[], s: number): number {
  let start = 0;
  let turn = 0;
  for (const seg of segments) {
    if (seg.type === 'spiral' && seg.offset) throw new Error('courseVariant: build variants from the A course');
    const len = seg.type === 'curve' ? (seg.radius * seg.angleDeg * Math.PI) / 180 : seg.length;
    const t = Math.max(0, Math.min(len, s - start));
    if (seg.type === 'curve') turn += t / seg.radius;
    if (seg.type === 'spiral') {
      const k0 = seg.fromRadius === null ? 0 : 1 / seg.fromRadius;
      const k1 = seg.toRadius === null ? 0 : 1 / seg.toRadius;
      turn += k0 * t + ((k1 - k0) * t * t) / (2 * len);
    }
    start += len;
    if (s <= start) break;
  }
  return turn;
}

/** The course on a rail moved `offset` metres outwards (B, C, D courses), width reduced by the offset. */
export function courseVariant(a: CourseData, offset: number, id: string, name: string): CourseData {
  const map = (s: number) => s + offset * turningBefore(a.segments, s);
  const start = new TrackGeometry(a.segments, a.direction, { origin: a.origin }).pose2D(0, offset);
  return {
    ...a,
    id,
    name,
    width: a.width - offset,
    ...(a.widthRange ? { widthRange: [a.widthRange[0] - offset, a.widthRange[1] - offset] as [number, number] } : {}),
    segments: offsetSegments(a.segments, offset),
    origin: start,
    elevation: a.elevation.map((p) => ({ s: map(p.s), h: p.h })),
    finishLine: map(a.finishLine),
    ...(a.chutes ? { chutes: a.chutes.map((c) => ({ ...c, joinS: map(c.joinS) })) } : {}),
  };
}
