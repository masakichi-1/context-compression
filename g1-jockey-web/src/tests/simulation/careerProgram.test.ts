import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CareerManager } from '../../career/CareerManager';
import { ProgramCalendar } from '../../career/ProgramCalendar';
import { WEEKS_PER_YEAR } from '../../career/CareerTypes';
import { DEBUTS_PER_YEAR, debutHorses, weeklyRetirements } from '../../career/CareerProgression';
import { selectField } from '../../career/RaceEntryManager';
import { jumpGrade } from '../../horse/JumpGrade';
import { RandomGenerator } from '../../core/RandomGenerator';
import { careerStateSchema } from '../../save/SaveSchema';
import { historySchema } from '../../world/Historical';
import { programSchema } from '../../world/Program';
import { AI_JOCKEYS, ROOKIE } from '../helpers/fixtures';
import { builtVenue, VENUE_SPECS } from '../helpers/jra';

/** Phase 10-C: the career on the real programme and the JRA venues, with the real GI winners. */
const template = programSchema.parse(JSON.parse(readFileSync('public/data/program/2026.json', 'utf8')));
const history = historySchema.parse(JSON.parse(readFileSync('public/data/history/g1.json', 'utf8')));
const built = VENUE_SPECS.map((v) => [v.id, builtVenue(v.id)] as const);
const refs = new Map(built.map(([id, cs]) => [id, cs.map((c) => ({ key: c.key, variant: c.variant, id: c.data.id, surface: c.data.surface, distances: (c.data.starts ?? []).map((s) => s.distance) }))]));
const courses = built.flatMap(([, cs]) => cs.map((c) => c.data));

function career(seed: string, startYear: number) {
  const ctx = { calendar: new ProgramCalendar(template, history, refs, seed, startYear), courses };
  return CareerManager.newCareer({ seed, player: { name: 'テスト騎手', skills: ROOKIE.skills }, aiJockeys: AI_JOCKEYS, startYear }, ctx);
}

describe('career on the real programme (Phase 10-C)', () => {
  it('offers each week three races of that weekend on implemented courses', () => {
    const cal = new ProgramCalendar(template, history, refs, 'cal', 2005);
    const ids = new Set(courses.map((c) => c.id));
    let g1 = 0;
    for (let w = 0; w < WEEKS_PER_YEAR; w++) {
      const slots = cal.racesForWeek(w);
      expect(slots.length, `week ${w}`).toBeGreaterThanOrEqual(2);
      for (const s of slots) {
        expect(ids.has(s.courseId), s.courseId).toBe(true);
        expect(s.date!.startsWith('2005')).toBe(true);
        expect(s.courseId.startsWith(s.venueId!)).toBe(true);
        // 2005: the old class names
        expect(s.label).not.toMatch(/勝クラス/);
        if (s.raceClass === 'g1') g1++;
      }
    }
    expect(g1).toBeGreaterThanOrEqual(20);
    expect(cal.upcomingGraded(0, 4)).toHaveLength(4);
  });

  it('brings the real winner into its GI: ディープインパクト in the 2005 東京優駿', () => {
    const cm = career('deep', 2005);
    const cal = cm.ctx.calendar as ProgramCalendar;
    const week = Array.from({ length: WEEKS_PER_YEAR }, (_, w) => w).find((w) => cal.racesForWeek(w).some((s) => s.historical?.name === 'ディープインパクト' && s.name.includes('東京優駿')))!;
    expect(week).toBeGreaterThan(15);
    while (cm.state.week < week) {
      for (const o of cm.state.offers) if (o.status === 'open') cm.respond(o.raceId, false);
      cm.advanceWeek();
    }
    const derby = cm.state.races.find((r) => r.name.includes('東京優駿'))!;
    expect(derby).toBeDefined();
    expect(derby.venueId).toBe('tokyo');
    expect(derby.distance).toBe(2400);
    expect(derby.date).toBe('2005-05-29');
    const names = derby.horseIds.map((id) => cm.horse(id).data.name);
    expect(names).toContain('ディープインパクト');
    const deep = cm.state.horses.find((h) => h.data.name === 'ディープインパクト')!;
    expect(deep.data.coat).toBe('鹿毛');
    expect(deep.data.age).toBe(3);
    // the save keeps the real-programme fields
    const saved = careerStateSchema.parse(JSON.parse(JSON.stringify(cm.state)));
    expect(saved.startYear).toBe(2005);
    expect(saved.races.find((r) => r.id === derby.id)?.label).toMatch(/東京11R/);
  });

  it('runs a ride in full physics on the venue course', () => {
    const cm = career('ride', 2026);
    const o = cm.state.offers[0]!;
    cm.respond(o.raceId, true);
    const race = cm.race(o.raceId);
    expect(race.venueId).toBeDefined();
    const { result, outcome } = cm.autoRide(o.raceId);
    expect(result.finished).toBe(true);
    expect(outcome.place).toBeGreaterThanOrEqual(1);
    cm.advanceWeek();
    expect(cm.state.week).toBe(1);
  }, 120_000);

  it('same day, same course: the whole day of races is run at one course, and nobody rides at two courses on one date', () => {
    const cm = career('oneday', 2010);
    let multiVenueDays = 0;
    for (let w = 0; w < 30; w++) {
      const grid = cm.ctx.calendar.weekProgram!(cm.state.week);
      const venuesByDate = new Map<string, Set<string>>();
      for (const g of grid) venuesByDate.set(g.date, (venuesByDate.get(g.date) ?? new Set()).add(g.venueId));
      for (const v of venuesByDate.values()) if (v.size > 1) multiVenueDays++;
      // the races run are those of the player's course of each date
      const mine = cm.playerVenues();
      for (const r of cm.state.races) expect(r.venueId, `week ${w} ${r.date}`).toBe(mine[r.date!]);
      const playerDay = new Map<string, Set<string>>();
      for (const r of cm.state.races) if (r.jockeyIds.includes(cm.state.playerId)) playerDay.set(r.date!, (playerDay.get(r.date!) ?? new Set()).add(r.venueId!));
      for (const [d, v] of playerDay) expect(v.size, `week ${w} ${d}`).toBe(1);
      for (const o of cm.state.offers) cm.respond(o.raceId, true);
      for (const p of cm.pendingRides()) cm.quickPlayerRace(p.race.id);
      cm.advanceWeek();
    }
    expect(multiVenueDays).toBeGreaterThan(0); // several courses on a day: the check was really exercised
  });

  it('a whole day of races: 12 races at the player\'s course on each day, fields of the programme\'s size, at most 8 rides a day, and the course can be chosen', () => {
    const cm = career('fullday', 2011);
    const days = new Set(cm.state.races.map((r) => r.date));
    expect(cm.state.races.length).toBeGreaterThanOrEqual(10 * days.size);
    for (const r of cm.state.races) expect(r.horseIds.length).toBeGreaterThanOrEqual(6);
    for (const d of days) expect(cm.state.races.filter((r) => r.date === d && r.jockeyIds.includes(cm.state.playerId)).length).toBeLessThanOrEqual(8);
    // choosing another course of a date makes that date's races run there
    const grid = cm.ctx.calendar.weekProgram!(cm.state.week);
    const date = grid[0]!.date;
    const other = [...new Set(grid.filter((g) => g.date === date).map((g) => g.venueId))].find((v) => v !== cm.playerVenues()[date]);
    if (other) {
      cm.chooseVenue(date, other);
      expect(cm.state.races.filter((r) => r.date === date).every((r) => r.venueId === other)).toBe(true);
    }
  });

  it('the week grid lists every race of the meetings, and each offer sits on one of its cells (依頼あり)', () => {
    const cm = career('grid', 2012);
    const cal = cm.ctx.calendar;
    let withOffer = 0;
    for (let w = 0; w < 12; w++) {
      const grid = cal.weekProgram!(cm.state.week);
      expect(grid.length).toBeGreaterThanOrEqual(24); // at least two courses over a day or two, 12 races each
      expect(Math.max(...grid.map((g) => g.raceNo))).toBe(12);
      const cells = new Set(grid.map((g) => `${g.date}|${g.venueId}|${g.raceNo}`));
      expect(cells.size).toBe(grid.length);
      for (const r of cm.state.races) {
        expect(r.raceNo).toBeGreaterThanOrEqual(1);
        expect(cells.has(`${r.date}|${r.venueId}|${r.raceNo}`), r.label).toBe(true);
      }
      withOffer += cm.state.offers.length > 0 ? 1 : 0;
      for (const o of cm.state.offers) cm.respond(o.raceId, true);
      for (const p of cm.pendingRides()) cm.quickPlayerRace(p.race.id);
      cm.advanceWeek();
    }
    expect(withOffer).toBeGreaterThan(0);
  });

  it('horses retire over the year and not all at its end: maidens at the 未勝利 limit, the old, the injured, the hopeless', () => {
    const cm = career('retire', 2012);
    const s = cm.state;
    const rng = new RandomGenerator('retire-test');
    const horseAge = (h: (typeof s.horses)[number]) => (h.ageWeeks0 + s.week) / WEEKS_PER_YEAR;
    expect(s.horses.filter((h) => !h.retired).length).toBe(5000);
    expect(Math.max(...s.horses.filter((h) => h.horseClass === 'maiden' && !h.jumper).map(horseAge))).toBeLessThan(3.75);
    const perWeek: number[] = [];
    let debuts = 0;
    const debutWeeks: number[] = [];
    const debutAges: number[] = [];
    const before = s.horses.length;
    for (let w = 0; w < 52; w++) {
      s.week++;
      perWeek.push(weeklyRetirements(s, rng));
      const d = debutHorses(s, rng);
      debuts += d;
      if (d > 0) debutWeeks.push((s.week % WEEKS_PER_YEAR) + 1);
      for (const h of s.horses.slice(s.horses.length - d)) debutAges.push(horseAge(h));
      // nothing alive is a maiden past the limit or eight years old
      for (const h of s.horses) if (!h.retired) {
        expect(horseAge(h)).toBeLessThan(h.jumper ? 11 : 8);
        if (h.horseClass === 'maiden' && !h.jumper) expect(horseAge(h)).toBeLessThan(3.75);
      }
    }
    const total = perWeek.reduce((a, b) => a + b, 0);
    expect(total).toBeGreaterThan(500); // a year of a world of thousands
    expect(Math.max(...perWeek)).toBeLessThan(total * 0.12); // no week takes more than a tenth of the year's
    expect(perWeek.filter((n) => n > 0).length).toBeGreaterThan(40); // retirements in nearly every week
    // debut is the only way in: new horses come only in the debut weeks (June to March), unraced, two or three years old
    expect(debuts).toBeGreaterThan(DEBUTS_PER_YEAR * 0.85);
    expect(debuts).toBeLessThan(DEBUTS_PER_YEAR * 1.15);
    expect(debutWeeks.every((w) => w >= 22 || w <= 12)).toBe(true);
    const fresh = s.horses.slice(before);
    expect(fresh.length).toBe(debuts);
    for (const h of fresh) {
      expect(h.record.starts).toBe(0);
      expect(h.horseClass).toBe('maiden');
    }
    // at its debut a horse is two (summer to winter) or just three (the first months)
    expect(Math.min(...debutAges)).toBeGreaterThanOrEqual(2);
    expect(Math.max(...debutAges)).toBeLessThan(3.4);
    expect(s.horses.filter((h) => !h.retired).length).toBe(5000 - total + debuts);
  });

  it('新馬戦 takes only horses that have not raced', () => {
    const cm = career('newcomer', 2012);
    const s = cm.state;
    // somebody has raced
    for (const h of s.horses.filter((x) => x.horseClass === 'maiden').slice(0, 800)) h.record.starts = 2;
    const slot = { name: '新馬', raceClass: 'maiden' as const, courseId: 'x', distance: 1600, going: 'firm' as const, newcomer: true };
    const field = selectField(s, slot, new RandomGenerator('nc'));
    expect(field.length).toBeGreaterThanOrEqual(8);
    for (const h of field) expect(h.record.starts).toBe(0);
    const plain = selectField(s, { ...slot, newcomer: false }, new RandomGenerator('nc'));
    expect(plain.some((h) => h.record.starts > 0) || plain.length > 0).toBe(true);
  });
});

describe('障害 in the career', () => {
  it('jump races are on the programme on a venue turf course, and only jumpers run in them', () => {
    const cm = career('jump', 2015);
    const cal = cm.ctx.calendar as ProgramCalendar;
    const jumpers = cm.state.horses.filter((h) => h.jumper);
    expect(jumpers.length).toBeGreaterThanOrEqual(150);
    let seen = 0;
    for (let w = 0; w < WEEKS_PER_YEAR; w++) {
      for (const s of cal.racesForWeek(w).filter((x) => x.jump)) {
        seen++;
        expect(s.courseId).toMatch(/turf/);
        expect(s.label).toMatch(/障害/);
        const field = selectField(cm.state, s, new RandomGenerator(`f${w}`));
        expect(field.length).toBeGreaterThanOrEqual(8);
        expect(field.every((h) => h.jumper)).toBe(true);
      }
    }
    expect(seen).toBeGreaterThanOrEqual(10);
  }, 120_000);

  it('jumpers have a 飛越 grade (S–D) that survives a save, and flat horses are D', () => {
    const cm = career('jumpgrade', 2015);
    const jumpers = cm.state.horses.filter((h) => h.jumper);
    const grades = new Set(jumpers.map((h) => jumpGrade(h.data.abilities.jumping)));
    expect(grades.size).toBeGreaterThanOrEqual(3);
    expect(jumpers.every((h) => h.peak.jumping !== undefined)).toBe(true);
    expect(jumpGrade(undefined)).toBe('D');
    expect(jumpGrade(90)).toBe('S');
    expect(careerStateSchema.safeParse(JSON.parse(JSON.stringify(cm.state))).success).toBe(true);
    const j = careerStateSchema.parse(JSON.parse(JSON.stringify(cm.state))).horses.find((h) => h.jumper)!;
    expect(j.peak.jumping).toBeDefined();
  }, 120_000);
});
