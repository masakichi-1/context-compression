import { RandomGenerator } from '../core/RandomGenerator';
import type { Going } from '../core/Types';
import { courseFor, type CourseRef } from '../world/Courses';
import type { HistoryFile, HistoryHorse } from '../world/Historical';
import { g1Runnings } from '../world/Historical';
import { programFor, type ProgramFile, type ProgramRace } from '../world/Program';
import type { RaceSlot } from './CalendarManager';
import { WEEKS_PER_YEAR, weekOfYear, type RaceClass } from './CareerTypes';

/**
 * The career's weekly races from the real programme (Phase 10-C): career week w of season Y is the
 * w-th race weekend of Y's programme (the 2026 programme moved to Y). Each week offers that
 * weekend's maiden race, a conditions race and its feature (the GI when there is one), on the
 * venue's real course; a GI also brings that year's real winner into the field.
 */
export interface RaceCalendar {
  going(week: number): Going;
  racesForWeek(week: number): RaceSlot[];
  upcomingGraded(week: number, count?: number): { week: number; name: string; raceClass: RaceClass }[];
  /** Every race of the week's meetings (all venues, all days, 1R–12R) for the schedule grid; absent for the sample calendar. */
  weekProgram?(week: number): GridRace[];
  /** All races (1R–12R) of the given venue on each given date: where the player is that day. */
  slotsAt?(week: number, venueByDate: Record<string, string>): RaceSlot[];
}

/** One race of the week's programme as the schedule grid shows it. */
export interface GridRace {
  date: string;
  venueId: string;
  raceNo: number;
  /** Two or three characters: 新馬, 未勝利, 1勝, 2勝, 3勝, OP, GⅠ… */
  short: string;
  raceClass: RaceClass;
  /** A graded race (重賞・GI). */
  graded: boolean;
  /** 障害 */
  jump?: boolean;
}

const SHORT_CLASS: Record<string, string> = { newcomer: '新馬', maiden: '未勝利', win1: '1勝', win2: '2勝', win3: '3勝', open: 'OP' };
const SHORT_GRADE: Record<string, string> = { G1: 'GⅠ', G2: 'GⅡ', G3: 'GⅢ', L: 'L', JG1: 'JGⅠ', JG2: 'JGⅡ', JG3: 'JGⅢ' };
const SHORT_JUMP: Record<string, string> = { maiden: '障未', open: '障OP' };

export const VENUE_JA: Record<string, string> = {
  sapporo: '札幌', hakodate: '函館', fukushima: '福島', niigata: '新潟', tokyo: '東京', nakayama: '中山', chukyo: '中京', kyoto: '京都', hanshin: '阪神', kokura: '小倉',
};

export function raceClassOf(r: Pick<ProgramRace, 'class' | 'grade'>): RaceClass {
  if (r.grade === 'G1' || r.grade === 'JG1') return 'g1';
  if (r.grade === 'G2' || r.grade === 'JG2') return 'g2';
  if (r.grade === 'G3' || r.grade === 'JG3') return 'g3';
  return ({ newcomer: 'maiden', maiden: 'maiden', win1: 'c1', win2: 'c2', win3: 'c3', open: 'open' } as const)[r.class];
}

const GRADE_ORDER: Record<string, number> = { G1: 5, G2: 4, G3: 3, L: 2 };

export class ProgramCalendar implements RaceCalendar {
  private readonly years = new Map<number, { weekends: ProgramRace[][] }>();
  private readonly winners = new Map<string, string>();
  private readonly realHorses = new Map<string, HistoryHorse>();

  constructor(
    private readonly template: ProgramFile,
    private readonly history: HistoryFile | null,
    /** Course of each venue (the implemented 3D courses). */
    private readonly courses: Map<string, CourseRef[]>,
    readonly seed: string,
    /** The season of career week 0. */
    readonly startYear: number,
  ) {
    for (const h of history?.horses ?? []) {
      if (h.overseas) continue;
      this.realHorses.set(h.name, h);
      for (const g of h.g1) this.winners.set(`${g.code}-${g.year}`, h.name);
    }
  }

  yearOf(week: number): number {
    return this.startYear + Math.floor(week / WEEKS_PER_YEAR);
  }

  private season(year: number) {
    let s = this.years.get(year);
    if (!s) {
      const program = programFor(this.template, year, this.history ? g1Runnings(this.history) : []).filter(
        (r) => (r.section === 'flat' && courseFor(r, this.courses.get(r.venue) ?? []) !== null) || (r.section === 'jump' && this.jumpCourse(r.venue) !== null),
      );
      // race weekends: Saturday–Monday of one week together
      const byWeek = new Map<string, ProgramRace[]>();
      for (const r of program) {
        const d = new Date(`${r.date}T00:00:00Z`);
        const monday = new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 86_400_000).toISOString().slice(0, 10);
        byWeek.set(monday, [...(byWeek.get(monday) ?? []), r]);
      }
      s = { weekends: [...byWeek.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([, rs]) => rs) };
      this.years.set(year, s);
    }
    return s;
  }

  /** The programme races of a career week (the whole weekend). */
  weekend(week: number): ProgramRace[] {
    const s = this.season(this.yearOf(week));
    return s.weekends[Math.min(weekOfYear(week) - 1, s.weekends.length - 1)] ?? [];
  }

  going(week: number): Going {
    const r = new RandomGenerator(`${this.seed}:going:${week}`).next();
    return r < 0.6 ? 'firm' : r < 0.8 ? 'good' : r < 0.92 ? 'yielding' : 'soft';
  }

  /** 障害: a steeplechase runs on the venue's inner turf course (its first turf course), with obstacles on the straights. */
  private jumpCourse(venue: string): string | null {
    const turf = (this.courses.get(venue) ?? []).filter((c) => c.surface === 'turf');
    return (turf.find((c) => c.key.endsWith('inner')) ?? turf.find((c) => c.variant === 'A' || c.variant === '') ?? turf[0])?.id ?? null;
  }

  private slot(r: ProgramRace, going: Going): RaceSlot {
    const real = r.g1Code && !r.notYetG1 ? this.winners.get(`${r.g1Code}-${r.year}`) : undefined;
    return {
      name: r.name ?? r.classLabel,
      raceClass: raceClassOf(r),
      courseId: (r.section === 'jump' ? this.jumpCourse(r.venue) : courseFor(r, this.courses.get(r.venue) ?? []))!,
      ...(r.section === 'jump' ? { jump: true } : {}),
      distance: r.distance,
      going,
      venueId: r.venue,
      raceNo: r.raceNo,
      maxRunners: r.maxRunners,
      ...(r.class === 'newcomer' ? { newcomer: true } : {}),
      date: r.date,
      label: `${VENUE_JA[r.venue] ?? r.venue}${r.raceNo}R ${r.ageLabel}${r.fillies ? '牝馬' : ''} ${r.section === 'jump' ? '障害' : ''}${r.classLabel}`,
      ...(real && this.realHorses.has(real) ? { historical: this.realHorses.get(real)! } : {}),
    };
  }

  racesForWeek(week: number): RaceSlot[] {
    const races = this.weekend(week);
    if (races.length === 0) return [];
    const rng = new RandomGenerator(`${this.seed}:week:${week}`);
    const going = this.going(week);
    const pick = (list: ProgramRace[]) => (list.length ? list[Math.floor(rng.next() * list.length)]! : null);
    const maiden = pick(races.filter((r) => r.class === 'maiden' && r.age !== '2')) ?? pick(races.filter((r) => r.class === 'maiden' || r.class === 'newcomer'));
    const cond = (['win1', 'win2', 'win3'] as const)[week % 3]!;
    const conditions = pick(races.filter((r) => r.class === cond)) ?? pick(races.filter((r) => r.class === 'win1' || r.class === 'win2' || r.class === 'win3'));
    const feature = [...races]
      .filter((r) => r.class === 'open')
      .sort((a, b) => (GRADE_ORDER[b.grade ?? ''] ?? (b.special ? 1 : 0)) - (GRADE_ORDER[a.grade ?? ''] ?? (a.special ? 1 : 0)) || b.prize[0]! - a.prize[0]!)[0];
    return [maiden, conditions, feature ?? null].filter((r): r is ProgramRace => r !== null).map((r) => this.slot(r, going));
  }

  weekProgram(week: number): GridRace[] {
    return this.weekend(week).map((r) => ({
      date: r.date,
      venueId: r.venue,
      raceNo: r.raceNo,
      short: (r.grade && SHORT_GRADE[r.grade]) || (r.section === 'jump' ? SHORT_JUMP[r.class] : SHORT_CLASS[r.class]) || 'OP',
      ...(r.section === 'jump' ? { jump: true } : {}),
      raceClass: raceClassOf(r),
      graded: r.grade === 'G1' || r.grade === 'G2' || r.grade === 'G3',
    }));
  }

  slotsAt(week: number, venueByDate: Record<string, string>): RaceSlot[] {
    const going = this.going(week);
    return this.weekend(week)
      .filter((r) => venueByDate[r.date] === r.venue)
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.raceNo - b.raceNo))
      .map((r) => this.slot(r, going));
  }

  upcomingGraded(week: number, count = 4): { week: number; name: string; raceClass: RaceClass }[] {
    const out: { week: number; name: string; raceClass: RaceClass }[] = [];
    for (let w = week; w < week + WEEKS_PER_YEAR && out.length < count; w++) {
      const g = this.weekend(w)
        .filter((r) => r.grade === 'G1' || r.grade === 'G2' || r.grade === 'G3')
        .sort((a, b) => (GRADE_ORDER[b.grade!] ?? 0) - (GRADE_ORDER[a.grade!] ?? 0))[0];
      if (g) out.push({ week: w, name: g.name ?? g.classLabel, raceClass: raceClassOf(g) });
    }
    return out;
  }
}
