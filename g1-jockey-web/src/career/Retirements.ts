import { RandomGenerator } from '../core/RandomGenerator';
import { WEEKS_PER_YEAR, type CareerJockey, type CareerState, type Trainer, type TrainerStyle, type TrainingCenter } from './CareerTypes';
import { TRAINER_STYLE } from './CareerTypes';

/**
 * 引退とデビュー of jockeys and trainers: a jockey retires at 60 at the latest and very often much earlier (most leave
 * in their forties or fifties, some when they stop winning); a trainer retires at 70 at the latest, and at 65–69 quite
 * often. When some have gone, new jockeys (from the jockeys' school, every March) and new trainers (those who passed the
 * licence, every March) arrive, as many as left in the year before, so the numbers hold. The retired stay in the save for the record
 * but ride and train no more; a retired trainer's horses move to other stables.
 */
export const JOCKEY_RETIRE_AGE = 60;
export const TRAINER_RETIRE_AGE = 70;

export const jockeyAge = (j: CareerJockey, week: number): number => (j.age0 ?? 35) + week / WEEKS_PER_YEAR;
export const trainerAge = (t: Trainer, week: number): number => (t.age0 ?? 55) + week / WEEKS_PER_YEAR;

/** Yearly chance that a jockey of this age retires (before the forced age): rises through the thirties, forties and fifties. */
export function jockeyYearlyHazard(age: number, recentWins: number): number {
  let p = age < 30 ? 0.03 : age < 35 ? 0.04 : age < 40 ? 0.06 : age < 45 ? 0.09 : age < 50 ? 0.14 : age < 55 ? 0.22 : 0.35;
  if (age >= 28 && recentWins < 5) p += 0.1; // hardly winning any more
  return Math.min(0.9, p);
}
/** Yearly chance that a trainer retires before the forced age. */
export function trainerYearlyHazard(age: number): number {
  return age < 50 ? 0.01 : age < 60 ? 0.02 : age < 65 ? 0.06 : 0.18;
}
const weekly = (yearly: number) => 1 - Math.pow(1 - yearly, 1 / WEEKS_PER_YEAR);

export interface StaffEvent {
  week: number;
  kind: 'jockey-retire' | 'trainer-retire' | 'jockey-debut' | 'trainer-debut';
  name: string;
  age: number;
}

const log = (s: CareerState, e: StaffEvent): void => {
  s.staffLog = [...(s.staffLog ?? []), e].slice(-80);
};

export const activeTrainers = (s: CareerState): Trainer[] => s.trainers.filter((t) => !t.retired);

/** Weekly: who retires this week. The player is not retired by age. Returns [jockeys, trainers]. */
export function weeklyStaffRetirements(s: CareerState, rng: RandomGenerator): [number, number] {
  let nj = 0;
  let nt = 0;
  for (const j of s.jockeys) {
    if (j.retired || j.isPlayer) continue;
    const age = jockeyAge(j, s.week);
    const recent = j.recentWins.filter((w) => w > s.week - WEEKS_PER_YEAR).length;
    if (age >= JOCKEY_RETIRE_AGE || rng.chance(weekly(jockeyYearlyHazard(age, recent)))) {
      j.retired = true;
      j.retiredWeek = s.week;
      nj++;
      for (const h of s.horses) if (h.mainJockeyId === j.id) h.mainJockeyId = null; // a horse loses its 主戦 when he retires
      log(s, { week: s.week, kind: 'jockey-retire', name: j.name, age: Math.floor(age) });
    }
  }
  for (const t of s.trainers) {
    if (t.retired) continue;
    const age = trainerAge(t, s.week);
    if (age >= TRAINER_RETIRE_AGE || rng.chance(weekly(trainerYearlyHazard(age)))) {
      t.retired = true;
      t.retiredWeek = s.week;
      nt++;
      log(s, { week: s.week, kind: 'trainer-retire', name: t.name, age: Math.floor(age) });
      handOverStable(s, t, rng);
    }
  }
  return [nj, nt];
}

/** A retiring trainer's horses go to other stables (of the same centre where there is one); a master's apprentice goes with the best-trusted stable. */
function handOverStable(s: CareerState, t: Trainer, rng: RandomGenerator): void {
  const others = activeTrainers(s);
  if (others.length === 0) return;
  const same = others.filter((o) => o.center === t.center);
  for (const h of s.horses) {
    if (h.trainerId !== t.id) continue;
    const pool = same.length > 0 && rng.chance(0.7) ? same : others;
    h.trainerId = pool[rng.int(0, pool.length - 1)]!.id;
  }
  if (s.homeTrainerId === t.id) {
    // the master retires: the apprentice stays with the stable the best trusted, of the same centre by preference
    const ranked = [...(same.length > 0 ? same : others)].sort((a, b) => (s.trust.trainers[b.id] ?? 30) - (s.trust.trainers[a.id] ?? 30));
    s.homeTrainerId = ranked[0]!.id;
    if (s.knownTrainers && !s.knownTrainers.includes(s.homeTrainerId)) s.knownTrainers.push(s.homeTrainerId);
  }
}

const SURNAMES = ['相沢', '芦田', '荒井', '有馬', '安西', '飯島', '五十嵐', '伊東', '今村', '岩田', '植村', '内山', '浦田', '大内', '大沢', '大竹', '岡崎', '小川', '押尾', '笠井', '金井', '兼子', '亀井', '唐沢', '川端', '菊池', '北川', '木村', '黒木', '郡司', '小松', '近藤', '齋藤', '榊', '桜井', '佐々木', '澤田', '重松', '品川', '須賀', '住田', '芹沢', '高井', '高崎', '田代', '田辺', '常盤', '土井', '友野', '中井', '仲村', '那須', '新井', '丹羽', '野島', '蓮見', '浜野', '早川', '平山', '福井', '藤本', '古賀', '細野', '前川', '増井', '松岡', '三田', '宮下', '本間', '森本', '安井', '柳沢', '山中', '依田', '若松'];
const GIVEN = ['光希', '誠', '大樹', '拓海', '翔平', '健司', '裕太', '祐', '洋平', '智也', '勇斗', '駿', '涼', '悠真', '雄太', '陽斗', '蒼太', '颯介', '凌', '壮真', '雅樹', '優斗', '宏', '拳', '彩斗', '柊斗', '龍之介', '想', '一郎', '遥', '和真', '慎', '貴大', '亮太', '直輝', '尚人', '仁', '空', '周平', '海', '輝', '航太', '琢磨', '哲也', '怜央', '昴', '章', '洸太', '進', '寛'];

function freshName(s: CareerState, rng: RandomGenerator): string {
  const used = new Set(s.jockeys.map((j) => j.name));
  for (let i = 0; i < 400; i++) {
    const n = `${SURNAMES[rng.int(0, SURNAMES.length - 1)]} ${GIVEN[rng.int(0, GIVEN.length - 1)]}`;
    if (!used.has(n)) return n;
  }
  return `${SURNAMES[0]} ${GIVEN[0]}${s.jockeys.length}`;
}

const TRAINER_SURNAMES = [...SURNAMES, '三宅', '大野', '矢島', '高梨', '宇野', '板垣', '宮原', '八代', '船橋', '奥山', '堀川', '村井', '羽田', '桐山'];

/** New jockeys and trainers every March: as many as left in the past year (jockeys at least 6, trainers at least 1). */
export function staffTurnover(s: CareerState, rng: RandomGenerator): void {
  const woy = (s.week % WEEKS_PER_YEAR) + 1;
  if (woy !== 10) return;
  const since = s.week - WEEKS_PER_YEAR;
  const left = (kind: StaffEvent['kind']) => (s.staffLog ?? []).filter((e) => e.kind === kind && e.week > since).length;
  const nj = Math.min(24, Math.max(6, left('jockey-retire')));
  for (let i = 0; i < nj; i++) {
    const n = (s.nextStaffSerial = (s.nextStaffSerial ?? 0) + 1);
    const base = rng.gaussian(0, 1);
    const sk = (mu: number, sd: number) => Math.round(Math.max(25, Math.min(60, mu + sd * (0.6 * base + 0.6 * rng.gaussian(0, 1)))));
    const name = freshName(s, rng);
    const age = rng.int(18, 20);
    const j: CareerJockey = {
      id: `ai-new-${n}`,
      name,
      isPlayer: false,
      age0: age - s.week / WEEKS_PER_YEAR,
      center: rng.chance(0.5) ? 'miho' : 'ritto',
      skills: { restraint: sk(38, 8), pushing: sk(40, 8), whip: sk(38, 8), balance: sk(42, 8), rhythm: sk(38, 8), perception: sk(34, 8) },
      style: { aggression: rng.int(15, 85), railPreference: rng.int(20, 70), patience: rng.int(20, 80), riskTolerance: rng.int(15, 80) },
      record: { rides: 0, wins: 0, places: 0, gradedWins: 0, g1Wins: 0, earnings: 0 },
      recentWins: [],
    };
    s.jockeys.push(j);
    s.rivalry[j.id] = { score: 0, ahead: 0, behind: 0 };
    log(s, { week: s.week, kind: 'jockey-debut', name, age });
  }
  const nt = Math.max(1, left('trainer-retire'));
  const styles: TrainerStyle[] = Object.keys(TRAINER_STYLE) as TrainerStyle[];
  for (let i = 0; i < nt; i++) {
    const n = (s.nextStaffSerial = (s.nextStaffSerial ?? 0) + 1);
    const used = new Set(s.trainers.map((t) => t.name));
    let name = '';
    for (let k = 0; k < 200 && (name === '' || used.has(name)); k++) name = `${TRAINER_SURNAMES[rng.int(0, TRAINER_SURNAMES.length - 1)]}厩舎`;
    if (used.has(name)) name = `${name.replace('厩舎', '')}${n}厩舎`;
    const age = rng.int(36, 44);
    const center: TrainingCenter = rng.chance(0.5) ? 'miho' : 'ritto';
    const t: Trainer = {
      id: `tr-new-${n}`,
      name,
      strictness: Math.round(rng.range(0.3, 0.9) * 100) / 100,
      style: styles[rng.int(0, styles.length - 1)]!,
      center,
      age0: age - s.week / WEEKS_PER_YEAR,
    };
    s.trainers.push(t);
    s.trust.trainers[t.id] = 30;
    log(s, { week: s.week, kind: 'trainer-debut', name, age });
    // a new stable starts with horses taken over from busy ones (a few young ones) — they come by debut and transfer
    const donors = s.horses.filter((h) => !h.retired && h.record.starts === 0).slice(0, 400);
    for (let k = 0; k < Math.min(12, donors.length); k++) donors[rng.int(0, donors.length - 1)]!.trainerId = t.id;
  }
}

