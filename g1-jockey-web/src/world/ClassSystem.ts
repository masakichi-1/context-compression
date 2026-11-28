/**
 * JRA class system by era (Phase 10-C).
 *
 * - Until the 2019 summer meetings (2019-06-08): 新馬・未勝利 → 500万円以下 → 1000万円以下 →
 *   1600万円以下 → オープン, and 降級: every year at the start of the summer meetings the 収得賞金
 *   of four-year-olds is halved for class purposes, so some drop back a class.
 * - From 2019-06-08: 1勝クラス・2勝クラス・3勝クラス (the same 500/1000/1600 万円 limits), no 降級.
 *   Programmes until the end of 2020 print both names: 1勝クラス（500万円以下）.
 * - From 2021: the new names alone.
 * - Ages: until 2000 JRA counted ages the old way (数え年: a horse is 1 at birth); from 2001 in
 *   completed years. The game keeps the modern age internally and prints the age of the time.
 *
 * 収得賞金 (earnings that decide the class) uses the official table of the 2026 programme
 * (一般事項 I 4 (3)) for every era: an approximation for the earlier years, whose amounts were
 * close to it (recorded in the docs).
 */
export type ClassKey = 'newcomer' | 'maiden' | 'win1' | 'win2' | 'win3' | 'open';
export type Era = 'old' | 'transition' | 'new';
/** 'YYYY-MM-DD' */
export type IsoDate = string;

export const NEW_CLASS_NAMES_FROM: IsoDate = '2019-06-08';
export const BOTH_NAMES_UNTIL: IsoDate = '2020-12-31';
export const MODERN_AGES_FROM_YEAR = 2001;
/** Last year with 降級 (the 2018 summer). */
export const LAST_DEMOTION_YEAR = 2018;

export function eraOf(date: IsoDate): Era {
  if (date < NEW_CLASS_NAMES_FROM) return 'old';
  if (date <= BOTH_NAMES_UNTIL) return 'transition';
  return 'new';
}

const OLD: Record<ClassKey, string> = { newcomer: '新馬', maiden: '未勝利', win1: '500万円以下', win2: '1000万円以下', win3: '1600万円以下', open: 'オープン' };
const NEW: Record<ClassKey, string> = { newcomer: '新馬', maiden: '未勝利', win1: '1勝クラス', win2: '2勝クラス', win3: '3勝クラス', open: 'オープン' };

/** The class name as the programme of that date printed it. */
export function classLabel(cls: ClassKey, date: IsoDate): string {
  const era = eraOf(date);
  if (era === 'old') return OLD[cls];
  if (era === 'transition' && OLD[cls] !== NEW[cls]) return `${NEW[cls]}（${OLD[cls]}）`;
  return NEW[cls];
}

/** Age condition of a race ('2', '3', '3+', '4+' in modern ages) as printed in `year`. */
export function ageConditionLabel(age: string, year: number): string {
  const n = Number.parseInt(age, 10);
  const up = age.endsWith('+');
  const shown = year < MODERN_AGES_FROM_YEAR ? n + 1 : n;
  return `${shown}歳${up ? '以上' : ''}`;
}

/** A horse's age (modern, completed years on 1 January) as printed in `year`. */
export function horseAgeLabel(birthYear: number, year: number): string {
  const age = year - birthYear;
  return `${year < MODERN_AGES_FROM_YEAR ? age + 1 : age}歳`;
}

/** Upper limit of 収得賞金 (万円) for each conditioned class. */
export const CLASS_LIMIT: Record<'win1' | 'win2' | 'win3', number> = { win1: 500, win2: 1000, win3: 1600 };

/** The class a horse belongs to, from its starts and 収得賞金 (万円). */
export function classOf(starts: number, earnings: number): ClassKey {
  if (earnings <= 0) return starts === 0 ? 'newcomer' : 'maiden';
  if (earnings <= CLASS_LIMIT.win1) return 'win1';
  if (earnings <= CLASS_LIMIT.win2) return 'win2';
  if (earnings <= CLASS_LIMIT.win3) return 'win3';
  return 'open';
}

export interface RaceForEarnings {
  section: 'flat' | 'jump';
  age: string;
  class: ClassKey;
  grade: string | null;
  special: boolean;
  /** 本賞金 1st–5th (千円). */
  prize: number[];
}

const floor10 = (man: number) => Math.floor(man / 10) * 10;

/**
 * 収得賞金 (万円) added for a placing (一般事項 I 4 (3) ロ, 2026 programme): a win, or 2nd in a graded
 * race.
 */
export function earningsGain(r: RaceForEarnings, place: number): number {
  const prizeMan = (i: number) => (r.prize[i] ?? 0) / 10; // 千円 → 万円
  const g = r.grade;
  if (place === 1) {
    if (g === 'G1' || g === 'G2' || g === 'JG1' || g === 'JG2') return floor10(prizeMan(0) / 2);
    if (g === 'G3' || g === 'JG3') return r.age === '2' ? 1600 : floor10(prizeMan(0) / 2);
    if (r.section === 'jump') return r.class === 'open' ? (r.special ? 750 : 600) : 400;
    switch (r.class) {
      case 'newcomer':
      case 'maiden':
        return 400;
      case 'win1':
        return 500;
      case 'win2':
        return 600;
      case 'win3':
        return 900;
      case 'open':
        if (r.age === '2') return g === 'L' ? 800 : 600;
        if (r.age === '3') return g === 'L' ? 1200 : 1000;
        return g === 'L' ? 1400 : 1200;
    }
  }
  if (place === 2) {
    if (g === 'G1' || g === 'G2' || g === 'JG1' || g === 'JG2') return floor10(prizeMan(1) / 2);
    if (g === 'G3' || g === 'JG3') return r.age === '2' ? 600 : floor10(prizeMan(1) / 2);
  }
  return 0;
}

/** 降級: the summer meetings of years until 2018 halve four-year-olds' 収得賞金 (for class only). */
export function demotedEarnings(earnings: number): number {
  return floor10(earnings / 2);
}

/** The first day of the summer meetings in a year (the 降級 date): the first Saturday of June on or after 6 June. */
export function summerStart(year: number): IsoDate {
  for (let d = 6; d <= 12; d++) {
    const t = new Date(Date.UTC(year, 5, d));
    if (t.getUTCDay() === 6) return t.toISOString().slice(0, 10);
  }
  return `${year}-06-08`;
}

/** May a horse of this class run in a race of that class? (A lower class may run up; 新馬 only for unraced horses.) */
export function eligibleForClass(horse: ClassKey, race: ClassKey): boolean {
  const order: ClassKey[] = ['newcomer', 'maiden', 'win1', 'win2', 'win3', 'open'];
  if (race === 'newcomer') return horse === 'newcomer';
  if (race === 'maiden') return horse === 'newcomer' || horse === 'maiden';
  // 1勝〜3勝: horses within the limit, i.e. this class or below (but no maiden in conditioned races)
  if (horse === 'newcomer' || horse === 'maiden') return false;
  return order.indexOf(horse) <= order.indexOf(race);
}
