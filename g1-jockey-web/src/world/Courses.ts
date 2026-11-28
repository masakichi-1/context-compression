/**
 * Which implemented course (Phase 9, 10 venues) a programme race runs on (Phase 10-C).
 * Jump races have no 3D course yet and are run by the quick result model only.
 */
export interface CourseRef {
  /** Venue course key: turf, turf-inner, turf-outer, turf-straight, dirt. */
  key: string;
  /** Rail position A–D ('' for dirt and the straight). */
  variant: string;
  id: string;
  surface: string;
  distances: number[];
}

export interface RaceCourseQuery {
  surface: 'turf' | 'dirt' | 'jump';
  distance: number;
  /** 内 / 外 / 直 (and longer notes such as 外→内) from the programme. */
  courseNote: string | null;
}

/** The course id for a race at a venue (A course unless the race names another), or null. */
export function courseFor(race: RaceCourseQuery, courses: CourseRef[]): string | null {
  if (race.surface === 'jump') return null;
  const note = race.courseNote ?? '';
  const want = note.startsWith('内') ? 'inner' : note.startsWith('外') ? 'outer' : note.startsWith('直') ? 'straight' : null;
  const cands = courses.filter((c) => c.surface === race.surface && c.distances.includes(race.distance));
  const pick = (list: CourseRef[]) => list.find((c) => c.variant === 'A' || c.variant === '') ?? list[0] ?? null;
  const named = want ? cands.filter((c) => c.key.endsWith(want)) : [];
  return (pick(named) ?? pick(cands))?.id ?? null;
}
