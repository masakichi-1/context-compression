import { z } from 'zod';
import { ageConditionLabel, classLabel, type ClassKey, type IsoDate } from './ClassSystem';

/**
 * The race programme of any year (Phase 10-C): the official 2026 JRA programme is the template
 * for every season. A race keeps its weekday, venue, class and conditions; its date moves by whole
 * weeks to the same part of year Y. GI races take the date, venue and course of that year's real
 * running (from the GI history), and a race that was not yet a GI in that year runs as a GII.
 */
const raceSchema = z.object({
  date: z.string(),
  venue: z.string(),
  kai: z.number(),
  day: z.number(),
  raceNo: z.number().int().min(1).max(12),
  postTime: z.string().nullable(),
  section: z.enum(['flat', 'jump']),
  age: z.enum(['2', '3', '3+', '4+']),
  class: z.enum(['newcomer', 'maiden', 'win1', 'win2', 'win3', 'open']),
  grade: z.string().nullable(),
  name: z.string().nullable(),
  special: z.boolean(),
  distance: z.number().int().positive(),
  surface: z.enum(['turf', 'dirt', 'jump']),
  finishSurface: z.enum(['turf', 'dirt', 'jump']),
  courseNote: z.string().nullable(),
  fillies: z.boolean(),
  weight: z.enum(['age', 'fixed', 'allowance', 'handicap']),
  flags: z.array(z.string()),
  prize: z.array(z.number()).length(5),
  prizeEstimated: z.boolean(),
  maxRunners: z.number().int().positive(),
  maxRunnersEstimated: z.boolean(),
});
export const programSchema = z.object({ source: z.string(), retrieved: z.string(), races: z.array(raceSchema.passthrough()) }).passthrough();
export type TemplateRace = z.infer<typeof raceSchema>;
export type ProgramFile = z.infer<typeof programSchema>;

/** One running of a GI in the history file. */
export interface G1Running {
  code: string;
  year: number;
  date?: string | null;
  venue?: string | null;
  surface?: string | null;
  distance?: number | null;
  name?: string | null;
}

export interface ProgramRace extends Omit<TemplateRace, 'class'> {
  /** Stable id within the year: `${year}-${templateDate}-${venue}-${raceNo}`. */
  id: string;
  year: number;
  class: ClassKey;
  /** GI code ('arima', …) for the template's GI races. */
  g1Code: string | null;
  /** The race was a GI in 2026 but not in this year. */
  notYetG1: boolean;
  /** Class and age condition as that year's programme printed them. */
  classLabel: string;
  ageLabel: string;
}

const TEMPLATE_YEAR = 2026;
const DAY = 86_400_000;

/** The template's GI races by name → the GI code of the history file. */
export const G1_CODES: [RegExp, string][] = [
  [/フェブラリー/, 'feb'],
  [/高松宮記念/, 'takamatsu'],
  [/大阪杯/, 'osaka'],
  [/桜花賞/, 'ouka'],
  [/中山グランドジャンプ/, 'ngj'],
  [/皐月賞/, 'satsuki'],
  [/天皇賞\(春\)/, 'haruten'],
  [/NHKマイル/, 'nmc'],
  [/ヴィクトリアマイル/, 'victoria'],
  [/優駿牝馬/, 'oaks'],
  [/東京優駿/, 'derby'],
  [/安田記念/, 'yasuda'],
  [/宝塚記念/, 'takara'],
  [/スプリンターズ/, 'sprint'],
  [/秋華賞/, 'shuka'],
  [/菊花賞/, 'kikka'],
  [/天皇賞\(秋\)/, 'akiten'],
  [/エリザベス女王杯/, 'eliza'],
  [/マイルチャンピオンシップ/, 'mile'],
  [/ジャパンカップ/, 'jc'],
  [/チャンピオンズカップ/, 'jcd'],
  [/阪神ジュベナイルフィリーズ/, 'hjf'],
  [/朝日杯/, 'afs'],
  [/中山大障害/, 'daishogai'],
  [/ホープフル/, 'hopeful'],
  [/有馬記念/, 'arima'],
];

/** Former names of GI races, as the history file writes them → the name of that time. */
const OLD_NAMES: [RegExp, string][] = [
  [/ジャパンカップダート|ジャパンCダート/, 'ジャパンカップダート'],
  [/阪神3歳牝馬/, '阪神3歳牝馬ステークス'],
  [/朝日杯3歳/, '朝日杯3歳ステークス'],
];

export function g1CodeOf(name: string | null): string | null {
  if (!name) return null;
  return G1_CODES.find(([re]) => re.test(name))?.[1] ?? null;
}

const toMs = (d: IsoDate) => Date.parse(`${d}T00:00:00Z`);
const toIso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Whole weeks between the template year and year Y, so that 1 January lands as close as it can. */
export function weekShift(year: number): number {
  const days = (toMs(`${year}-01-01`) - toMs(`${TEMPLATE_YEAR}-01-01`)) / DAY;
  return Math.round(days / 7) * 7;
}

/** A template date moved to year Y (same weekday, kept within the year). */
export function shiftDate(templateDate: IsoDate, year: number): IsoDate {
  let ms = toMs(templateDate) + weekShift(year) * DAY;
  const y = (m: number) => new Date(m).getUTCFullYear();
  while (y(ms) < year) ms += 7 * DAY;
  while (y(ms) > year) ms -= 7 * DAY;
  return toIso(ms);
}

/** The programme of year Y. `history` holds every GI running (only that year's are used). */
export function programFor(template: ProgramFile, year: number, history: G1Running[] = []): ProgramRace[] {
  const runs = new Map(history.filter((r) => r.year === year).map((r) => [r.code, r]));
  const out: ProgramRace[] = [];
  for (const t of template.races as TemplateRace[]) {
    const code = t.grade === 'G1' || t.grade === 'JG1' ? g1CodeOf(t.name) : null;
    let date = shiftDate(t.date, year);
    let { venue, distance, surface } = t;
    let grade = t.grade;
    let name = t.name;
    let notYetG1 = false;
    if (code && history.length > 0) {
      const run = runs.get(code);
      if (run) {
        if (run.date) date = run.date;
        if (run.venue) venue = run.venue;
        if (run.distance) distance = run.distance;
        if (run.surface === 'turf' || run.surface === 'dirt' || run.surface === 'jump') surface = run.surface;
        // a race renamed since then keeps that year's name (ジャパンカップダート until 2013, 阪神3歳牝馬S in 2000)
        const old = run.name ? OLD_NAMES.find(([re]) => re.test(run.name!)) : undefined;
        if (old) name = old[1];
      } else {
        grade = t.section === 'jump' ? 'JG2' : 'G2';
        notYetG1 = true;
      }
    }
    out.push({
      ...t,
      id: `${year}-${t.date}-${t.venue}-${t.raceNo}`,
      year,
      date,
      venue,
      distance,
      surface,
      grade,
      name,
      g1Code: code,
      notYetG1,
      classLabel: classLabel(t.class, date),
      ageLabel: ageConditionLabel(t.age, year),
    });
  }
  out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.venue < b.venue ? -1 : a.venue > b.venue ? 1 : a.raceNo - b.raceNo));
  return out;
}

/** Race days of a programme, in order. */
export function raceDays(program: ProgramRace[]): IsoDate[] {
  return [...new Set(program.map((r) => r.date))].sort();
}
