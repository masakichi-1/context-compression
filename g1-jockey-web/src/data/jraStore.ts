import { venueContext, type FacilitySpec, type VenueContext } from '../graphics/environment/Facilities';
import type { BuiltCourse } from '../racing/VenueLayout';
import type { CourseData } from '../racing/RaceCourse';
import type { DataRepository } from './DataRepository';
import { JraVenues } from './JraVenues';

/**
 * The JRA venues for the UI (Phase 9-8): one loader for the app, venues built on first use.
 */
let loader: Promise<JraVenues> | null = null;

export function jraVenues(): Promise<JraVenues> {
  loader ??= JraVenues.load(`${import.meta.env.BASE_URL}data/`);
  return loader;
}

/** A venue's courses (every variant) and its file. */
export async function loadVenue(id: string): Promise<{ courses: BuiltCourse[]; facilities: FacilitySpec | null; name: string }> {
  const v = await jraVenues();
  const courses = await v.venue(id);
  const spec = await v.spec(id);
  return { courses, facilities: (spec.facilities as FacilitySpec | undefined) ?? null, name: spec.name };
}

/** The app's repository plus a venue's courses, and the venue around a race on one of them. */
export async function venueRace(repo: DataRepository, venueId: string, courseId: string): Promise<{ repo: DataRepository; course: CourseData; venue: VenueContext | null }> {
  const { courses, facilities } = await loadVenue(venueId);
  const course = courses.find((c) => c.data.id === courseId)?.data;
  if (!course) throw new Error(`jraStore: no course ${courseId} at ${venueId}`);
  return {
    repo: repo.withCourses(courses.map((c) => c.data)),
    course,
    venue: facilities ? venueContext(courses, facilities, course) : null,
  };
}
