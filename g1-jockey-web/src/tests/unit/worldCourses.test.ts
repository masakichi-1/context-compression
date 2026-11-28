import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { courseFor, type CourseRef } from '../../world/Courses';
import { programSchema } from '../../world/Program';
import { builtVenue, VENUE_SPECS } from '../helpers/jra';

const TEMPLATE = programSchema.parse(JSON.parse(readFileSync('public/data/program/2026.json', 'utf8')));

describe('every race of the programme on an implemented course (Phase 10-C)', () => {
  it('finds a course of the 10 venues for each flat race', () => {
    const refs = new Map<string, CourseRef[]>(
      VENUE_SPECS.map((v) => [v.id, builtVenue(v.id).map((c) => ({ key: c.key, variant: c.variant, id: c.data.id, surface: c.data.surface, distances: (c.data.starts ?? []).map((s) => s.distance) }))]),
    );
    const missing: string[] = [];
    let flat = 0;
    for (const r of TEMPLATE.races) {
      if (r.section === 'jump') continue;
      flat++;
      const id = courseFor(r, refs.get(r.venue) ?? []);
      if (!id) missing.push(`${r.date} ${r.venue} R${r.raceNo} ${r.surface} ${r.distance} ${r.courseNote ?? ''}`);
      else {
        expect(id.startsWith(r.venue)).toBe(true);
        if (r.courseNote?.startsWith('内')) expect(id).toContain('inner');
        if (r.courseNote?.startsWith('外') && r.venue !== 'tokyo') expect(id).toMatch(/outer/);
      }
    }
    expect(flat).toBeGreaterThan(3300);
    expect(missing).toEqual([]);
  });
});
