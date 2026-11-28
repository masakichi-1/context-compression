import { z } from 'zod';
import type { HorseData } from '../horse/HorseEntity';
import type { JockeyData } from '../jockey/JockeyEntity';
import type { CourseData } from '../racing/RaceCourse';
import { DataValidationError, parseCourse, parseHorse, parseJockey } from './Validation';

export type FetchJson = (url: string) => Promise<unknown>;

const manifestSchema = z.object({
  horses: z.array(z.string()),
  courses: z.array(z.string()),
  jockeys: z.array(z.string()).default([]),
});

export const browserFetchJson: FetchJson = async (url) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`DataRepository: ${url} → HTTP ${res.status}`);
  return res.json();
};

/**
 * Data-driven content store (spec §10, §11). Loads `index.json` from a base URL,
 * then every listed file, validating each record with Zod. Fails loudly.
 */
export class DataRepository {
  private constructor(
    private readonly horseMap: Map<string, HorseData>,
    private readonly courseMap: Map<string, CourseData>,
    private readonly jockeyMap: Map<string, JockeyData> = new Map(),
  ) {}

  static async load(baseUrl: string, fetchJson: FetchJson = browserFetchJson): Promise<DataRepository> {
    const rawManifest = await fetchJson(`${baseUrl}index.json`);
    const m = manifestSchema.safeParse(rawManifest);
    if (!m.success) throw new DataValidationError('manifest', m.error.issues.map((i) => i.message));
    const horses = new Map<string, HorseData>();
    const courses = new Map<string, CourseData>();
    for (const file of m.data.horses) {
      const raw = await fetchJson(baseUrl + file);
      const list = Array.isArray(raw) ? raw : [raw];
      for (const r of list) addUnique(horses, parseHorse(r), 'horse');
    }
    for (const file of m.data.courses) {
      addUnique(courses, parseCourse(await fetchJson(baseUrl + file)), 'course');
    }
    const jockeys = new Map<string, JockeyData>();
    for (const file of m.data.jockeys) {
      const raw = await fetchJson(baseUrl + file);
      for (const r of Array.isArray(raw) ? raw : [raw]) addUnique(jockeys, parseJockey(r), 'jockey');
    }
    return new DataRepository(horses, courses, jockeys);
  }

  static fromRecords(horses: HorseData[], courses: CourseData[], jockeys: JockeyData[] = []): DataRepository {
    const hm = new Map<string, HorseData>();
    const cm = new Map<string, CourseData>();
    const jm = new Map<string, JockeyData>();
    for (const h of horses) addUnique(hm, parseHorse(h), 'horse');
    for (const c of courses) addUnique(cm, parseCourse(c), 'course');
    for (const j of jockeys) addUnique(jm, parseJockey(j), 'jockey');
    return new DataRepository(hm, cm, jm);
  }

  jockeys(): JockeyData[] {
    return [...this.jockeyMap.values()];
  }

  jockey(id: string): JockeyData {
    const j = this.jockeyMap.get(id);
    if (!j) throw new Error(`DataRepository: unknown jockey "${id}"`);
    return j;
  }

  horses(): HorseData[] {
    return [...this.horseMap.values()];
  }

  courses(): CourseData[] {
    return [...this.courseMap.values()];
  }

  horse(id: string): HorseData {
    const h = this.horseMap.get(id);
    if (!h) throw new Error(`DataRepository: unknown horse "${id}"`);
    return h;
  }

  /** This repository plus more courses (Phase 9-8: a JRA venue's courses, built on demand). */
  withCourses(extra: readonly CourseData[]): DataRepository {
    const cm = new Map(this.courseMap);
    for (const c of extra) if (!cm.has(c.id)) cm.set(c.id, parseCourse(c));
    return new DataRepository(this.horseMap, cm, this.jockeyMap);
  }

  course(id: string): CourseData {
    const c = this.courseMap.get(id);
    if (!c) throw new Error(`DataRepository: unknown course "${id}"`);
    return c;
  }
}

function addUnique<T extends { id: string }>(map: Map<string, T>, item: T, kind: string): void {
  if (map.has(item.id)) throw new Error(`DataRepository: duplicate ${kind} id "${item.id}"`);
  map.set(item.id, item);
}
