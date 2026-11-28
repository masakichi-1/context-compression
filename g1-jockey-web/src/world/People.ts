import { RandomGenerator } from '../core/RandomGenerator';
import type { JockeySkills } from '../jockey/JockeySkills';

/**
 * Fictional jockeys and trainers of the world (Phase 10-C). Every person is invented: names are
 * drawn from common surnames and given names, and the surnames of well-known JRA riders and
 * trainers are left out so that no combination reads as a real person. Each belongs to one of the
 * two training centres, 美浦 (east) or 栗東 (west).
 */
export type Center = 'miho' | 'ritto';
export const CENTER_LABEL: Record<Center, string> = { miho: '美浦', ritto: '栗東' };

export interface WorldJockey {
  id: string;
  name: string;
  center: Center;
  birthYear: number;
  /** First year with a licence. */
  debutYear: number;
  /** Last year riding (inclusive); null while active. */
  retiredYear: number | null;
  skills: JockeySkills;
  /** Overall level 0..100 (drives which rides they get and the quick race model). */
  level: number;
  /** Career wins (見習 allowance ends at 100 wins or after 5 years). */
  wins: number;
  rides: number;
}

export interface WorldTrainer {
  id: string;
  name: string;
  center: Center;
  birthYear: number;
  debutYear: number;
  retiredYear: number | null;
  /** Stable quality 0..100: better stables get better yearlings. */
  quality: number;
  wins: number;
}

const SURNAMES = [
  '青木', '秋山', '浅野', '荒井', '有村', '飯田', '石川', '市川', '今井', '岩崎', '上野', '植村', '江口', '大塚', '大野', '岡本', '小野寺',
  '加藤', '金子', '川上', '菊地', '木下', '工藤', '栗原', '小島', '小林', '斉藤', '佐野', '沢井', '清水', '白石', '菅原', '関口', '高野',
  '竹内', '田村', '千葉', '土屋', '寺田', '徳永', '中川', '中西', '永井', '西村', '野口', '服部', '浜田', '原田', '平野', '広瀬', '藤井',
  '堀内', '本間', '牧野', '丸山', '水野', '三宅', '村上', '望月', '森下', '矢野', '山内', '山崎', '横井', '吉岡', '渡部', '和田',
];
const GIVEN = [
  '亮', '翔', '大輔', '健太', '拓也', '直人', '雄一', '和也', '誠', '剛', '隼人', '颯太', '陽介', '慎也', '圭吾', '浩二', '修平', '光',
  '智也', '悠真', '蓮', '大地', '航', '真司', '雅人', '達也', '慶太', '翼', '海斗', '涼介', '康平', '俊介', '貴之', '秀樹', '学', '徹',
  '恵美', '美咲', '彩花', '奈々', '玲奈', '千尋',
];

function personName(rng: RandomGenerator, used: Set<string>): string {
  for (let i = 0; ; i++) {
    const n = `${rng.pick(SURNAMES)} ${rng.pick(GIVEN)}`;
    if (!used.has(n) || i > 200) {
      used.add(n);
      return n;
    }
  }
}

const clamp = (v: number, lo = 1, hi = 99) => Math.round(Math.max(lo, Math.min(hi, v)));

function skillsFor(rng: RandomGenerator, level: number): JockeySkills {
  const s = (sd = 6) => clamp(level + rng.gaussian(0, sd));
  return { restraint: s(), pushing: s(), whip: s(8), balance: s(), rhythm: s(8), perception: s(7) };
}

export interface PeopleOptions {
  seed: string;
  /** First season of the world. */
  year: number;
  jockeys?: number;
  trainers?: number;
}

/** The riders and stables at the start of a world, half in each centre. */
export function createPeople(o: PeopleOptions): { jockeys: WorldJockey[]; trainers: WorldTrainer[]; usedNames: Set<string> } {
  const rng = new RandomGenerator(`people:${o.seed}`);
  const used = new Set<string>();
  const jockeys: WorldJockey[] = [];
  const nJ = o.jockeys ?? 130;
  for (let i = 0; i < nJ; i++) {
    const age = rng.int(18, 52);
    const level = clamp(rng.gaussian(50, 12) + (age > 24 && age < 42 ? 4 : 0), 20, 95);
    jockeys.push(newJockey(rng, `jk-${String(i + 1).padStart(3, '0')}`, i % 2 === 0 ? 'miho' : 'ritto', o.year - age, Math.max(o.year - age + 18, o.year - 30), level, used));
  }
  const trainers: WorldTrainer[] = [];
  const nT = o.trainers ?? 190;
  for (let i = 0; i < nT; i++) {
    const age = rng.int(35, 69);
    trainers.push({
      id: `tr-${String(i + 1).padStart(3, '0')}`,
      name: personName(rng, used),
      center: i % 2 === 0 ? 'miho' : 'ritto',
      birthYear: o.year - age,
      debutYear: o.year - Math.max(0, age - 35 - rng.int(0, 5)),
      retiredYear: null,
      quality: clamp(rng.gaussian(50, 15), 10, 95),
      wins: 0,
    });
  }
  return { jockeys, trainers, usedNames: used };
}

function newJockey(rng: RandomGenerator, id: string, center: Center, birthYear: number, debutYear: number, level: number, used: Set<string>): WorldJockey {
  return { id, name: personName(rng, used), center, birthYear, debutYear, retiredYear: null, skills: skillsFor(rng, level), level, wins: 0, rides: 0 };
}

/**
 * The end of a season: riders over 50 (or weak ones over 40) and trainers at 70 retire (JRA's
 * trainers retire at 70), and new riders and stables join so that the numbers hold.
 */
export function turnOverPeople(rng: RandomGenerator, year: number, jockeys: WorldJockey[], trainers: WorldTrainer[], used: Set<string>, target: { jockeys: number; trainers: number }): { newJockeys: WorldJockey[]; newTrainers: WorldTrainer[] } {
  for (const j of jockeys) {
    if (j.retiredYear !== null) continue;
    const age = year - j.birthYear;
    if (age >= 55 || (age >= 50 && rng.chance(0.4)) || (age >= 40 && j.level < 40 && rng.chance(0.3))) j.retiredYear = year;
  }
  for (const t of trainers) {
    if (t.retiredYear === null && year - t.birthYear >= 70) t.retiredYear = year;
  }
  const newJockeys: WorldJockey[] = [];
  const active = jockeys.filter((j) => j.retiredYear === null);
  for (let k = 0; active.length + newJockeys.length < target.jockeys; k++) {
    const miho = active.filter((j) => j.center === 'miho').length + newJockeys.filter((j) => j.center === 'miho').length;
    const center: Center = miho * 2 < active.length + newJockeys.length ? 'miho' : 'ritto';
    newJockeys.push(newJockey(rng, `jk-${year}-${k + 1}`, center, year + 1 - 18 - rng.int(0, 2), year + 1, clamp(rng.gaussian(42, 10), 20, 80), used));
  }
  const newTrainers: WorldTrainer[] = [];
  const activeT = trainers.filter((t) => t.retiredYear === null);
  for (let k = 0; activeT.length + newTrainers.length < target.trainers; k++) {
    const miho = activeT.filter((t) => t.center === 'miho').length + newTrainers.filter((t) => t.center === 'miho').length;
    newTrainers.push({
      id: `tr-${year}-${k + 1}`,
      name: personName(rng, used),
      center: miho * 2 < activeT.length + newTrainers.length ? 'miho' : 'ritto',
      birthYear: year + 1 - rng.int(35, 50),
      debutYear: year + 1,
      retiredYear: null,
      quality: clamp(rng.gaussian(45, 12), 10, 85),
      wins: 0,
    });
  }
  return { newJockeys, newTrainers };
}

/** Riders grow while young and fade late (a season's change of level). */
export function ageJockey(rng: RandomGenerator, j: WorldJockey, year: number): void {
  const age = year - j.birthYear;
  const d = age < 28 ? rng.gaussian(2, 1.5) : age < 40 ? rng.gaussian(0.3, 1) : rng.gaussian(-1, 1);
  j.level = clamp(j.level + d, 15, 97);
  const k = Object.keys(j.skills) as (keyof JockeySkills)[];
  for (const s of k) j.skills[s] = clamp(j.skills[s] + d + rng.gaussian(0, 0.8));
}

/** 見習騎手: the weight allowance (kg) of a rider in a race of that date (none in graded races). */
export function apprenticeAllowance(j: WorldJockey, year: number): number {
  if (year - j.debutYear >= 5 || j.wins >= 100) return 0;
  if (j.wins < 30) return 3;
  if (j.wins < 50) return 2;
  return 1;
}
