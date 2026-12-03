import { z } from 'zod';
import type { RaceCalendar } from './ProgramCalendar';
import { RandomGenerator } from '../core/RandomGenerator';
import type { Going } from '../core/Types';
import type { HistoryHorse } from '../world/Historical';
import { WEEKS_PER_YEAR, weekOfYear, type RaceClass } from './CareerTypes';

export interface RaceSlot {
  name: string;
  raceClass: RaceClass;
  courseId: string;
  distance: number;
  going: Going;
  /** Real programme (Phase 10-C): the JRA venue, the date and the class as printed that year. */
  venueId?: string;
  raceNo?: number;
  /** Entries the race takes (from the programme). */
  maxRunners?: number;
  /** 新馬戦: only horses that have not raced yet. */
  newcomer?: boolean;
  /** 障害: a steeplechase. */
  jump?: boolean;
  date?: string;
  label?: string;
  /** The real winner of this GI that year: it runs in the race. */
  historical?: HistoryHorse;
}

const featureSchema = z.object({
  week: z.number().int().min(1).max(WEEKS_PER_YEAR),
  name: z.string().min(1),
  raceClass: z.enum(['open', 'g3', 'g2', 'g1']),
  courseId: z.string().min(1),
  distance: z.number().positive(),
});
export const calendarSchema = z.object({ dataStatus: z.enum(['sample', 'content']), note: z.string().optional(), features: z.array(featureSchema) });
export type CalendarData = z.infer<typeof calendarSchema>;

const TURF = 'sample-toto-turf';
const DIRT = 'sample-nishihama-dirt';
const UNDERCARD_DISTANCES = [1200, 1400, 1600, 1800, 2000, 2400];

/**
 * Weekly race programme (spec §12 カレンダー): three races a week — a maiden
 * race, a conditions race (1勝/2勝/3勝 in rotation) and a feature (a graded
 * race from the calendar data, otherwise an open race). Deterministic.
 */
export class CalendarManager implements RaceCalendar {
  private readonly features: Map<number, CalendarData['features'][number]>;

  constructor(data: unknown, readonly seed: string) {
    const parsed = calendarSchema.parse(data);
    this.features = new Map(parsed.features.map((f) => [f.week, f]));
  }

  going(week: number): Going {
    const r = new RandomGenerator(`${this.seed}:going:${week}`).next();
    return r < 0.6 ? 'firm' : r < 0.8 ? 'good' : r < 0.92 ? 'yielding' : 'soft';
  }

  racesForWeek(week: number): RaceSlot[] {
    const rng = new RandomGenerator(`${this.seed}:week:${week}`);
    const going = this.going(week);
    const pickCourse = () => (rng.chance(0.75) ? TURF : DIRT);
    const cond: RaceClass = (['c1', 'c2', 'c3'] as const)[week % 3]!;
    const slots: RaceSlot[] = [
      { name: '未勝利', raceClass: 'maiden', courseId: pickCourse(), distance: rng.pick(UNDERCARD_DISTANCES.slice(0, 5)), going },
      { name: cond === 'c1' ? '1勝クラス' : cond === 'c2' ? '2勝クラス' : '3勝クラス', raceClass: cond, courseId: pickCourse(), distance: rng.pick(UNDERCARD_DISTANCES), going },
    ];
    const f = this.features.get(weekOfYear(week));
    if (f) slots.push({ name: f.name, raceClass: f.raceClass, courseId: f.courseId, distance: f.distance, going });
    else slots.push({ name: 'オープン特別', raceClass: 'open', courseId: pickCourse(), distance: rng.pick(UNDERCARD_DISTANCES), going });
    return slots;
  }

  /** Next graded race at or after `week` (for the career screen's schedule). */
  upcomingGraded(week: number, count = 4): { week: number; name: string; raceClass: RaceClass }[] {
    const out: { week: number; name: string; raceClass: RaceClass }[] = [];
    for (let w = week; w < week + WEEKS_PER_YEAR && out.length < count; w++) {
      const f = this.features.get(weekOfYear(w));
      if (f && f.raceClass !== 'open') out.push({ week: w, name: f.name, raceClass: f.raceClass });
    }
    return out;
  }
}
