import { RandomGenerator } from '../core/RandomGenerator';
import { randomCharacters, shapeByCharacter } from '../horse/HorseCharacter';
import type { HorseAbilities, RunningStyle } from '../horse/HorseAttributes';
import type { HorseData } from '../horse/HorseEntity';
import type { JockeyData } from '../jockey/JockeyEntity';
import type { CareerHorse, CareerJockey, CareerState, GrowthType, HorseClass, Owner, OwnerPolicy, Trainer, TrainerStyle, TrainingCenter } from './CareerTypes';

export const CAREER_VERSION = 1;

const SYL = ['ア', 'カ', 'サ', 'タ', 'ナ', 'ハ', 'マ', 'ヤ', 'ラ', 'ワ', 'キ', 'シ', 'チ', 'ニ', 'ヒ', 'ミ', 'リ', 'ク', 'ス', 'ツ', 'ヌ', 'フ', 'ム', 'ユ', 'ル', 'ケ', 'セ', 'テ', 'ネ', 'ヘ', 'メ', 'レ', 'コ', 'ソ', 'ト', 'ノ', 'ホ', 'モ', 'ヨ', 'ロ'];
const TAIL = ['ー', 'ン', 'ッ', ''];
const SURNAMES = ['青山', '石田', '内田', '遠藤', '小川', '片山', '北村', '久保', '近藤', '坂本', '島田', '杉山', '高木', '谷口', '中島', '野村', '橋本', '福田', '前田', '松井', '宮本', '森田', '山本', '吉川', '渡辺', '内藤', '児玉', '上野', '白石', '柏木', '池上', '佐久間', '堀', '瀬戸', '林', '武田', '田口', '安田', '藤原', '松田', '藤田', '村田', '原', '小池', '松尾', '橘', '森', '東条', '西村', '永田', '篠田', '三浦', '高野', '泉', '寺田', '沼田', '今野', '浜田', '市川', '萩原', '米田', '倉田', '水野', '大久保', '高田', '赤松', '星野', '日高', '古田', '木下', '塚本', '横山', '滝沢', '中尾', '千田', '宮田', '梅田', '長谷', '宮崎', '斉藤', '本田', '加納', '山田', '吉田', '岡本', '桑原', '福島', '小栗', '八木', '石原', '神谷', '奥田', '中川', '稲垣', '丸山', '野田', '下田', '杉本', '江口', '関根'];
const OWNER_NAMES = ['サンライズ', 'ノーザン', 'グリーン', 'ブルースカイ', 'ミラクル', 'スターダスト', 'ホワイトベル', 'ゴールド', 'シルバー', 'フォレスト', 'オーシャン', 'レインボー', 'アサヒ', 'ミズキ', 'サクラ', 'ハヤブサ', 'ケンシン', 'ダイヤ', 'ロイヤル', 'エース', 'ヒカリ', 'クラウン', 'アルファ', 'ベータ', 'ミドリ', 'ニシキ', 'マルス', 'トモエ', 'コスモ', 'ヤマト', 'ユニバース', 'リバー', 'ドリーム', 'パール', 'ライジング', 'ダイナミック', 'ファースト', 'グランド', 'エクセル', 'ホープ', 'セイカ', 'タイガー', 'ポラリス', 'フジ', 'アトラス', 'クレスト', 'ウィンド', 'モーニング', 'トワイライト', 'ストーム', 'リボン', 'ルビー', 'エメラルド', 'サファイア', 'アメジスト', 'ブロンズ', 'プラチナ', 'コメット', 'オリオン', 'カメリア'];

const OWNER_SUFFIX = ['ホースクラブ', 'レーシング', 'ファーム', 'ステーブル', '牧場'];

function horseName(rng: RandomGenerator, used: Set<string>, crest?: string): string {
  // 冠名: most horses of an owner with a crest start with it; the rest of the name is shorter (a name is at most 9 characters)
  const useCrest = crest !== undefined && rng.chance(0.85);
  const room = useCrest ? 9 - crest!.length : 9;
  for (let tries = 0; ; tries++) {
    const n = useCrest ? 1 + rng.int(0, 2) : 3 + rng.int(0, 4);
    let s = '';
    for (let i = 0; i < n; i++) s += rng.pick(SYL) + (rng.chance(0.25) ? rng.pick(TAIL) : '');
    if (s.length <= room && s.length >= (useCrest ? 2 : 1)) {
      const full = (useCrest ? crest : '') + s;
      if (!used.has(full)) {
        used.add(full);
        return full;
      }
    }
    if (tries > 500) return `${useCrest ? crest : ''}${s}${tries}`.slice(0, 9);
  }
}

/** 障害馬 in the world at the start (about 5% of the registered horses). */
export const JUMPERS_AT_START = 220;
const CLASS_LEVEL: Record<HorseClass, number> = { maiden: 50, c1: 55, c2: 59, c3: 63, open: 67 };

/** Generates one horse for a class; `level` shifts its overall ability. */
/** 障害馬になる: schooled over fences, its 飛越 is raised (S to D by the draw, most are B or C). */
export function becomeJumper(h: CareerHorse, rng: RandomGenerator): void {
  h.jumper = true;
  const v = Math.round(Math.max(35, Math.min(98, rng.gaussian(63, 14))));
  h.peak.jumping = v;
  h.data.abilities.jumping = v;
}

export function generateHorse(rng: RandomGenerator, serial: number, horseClass: HorseClass, ageYears: number, owners: Owner[], trainers: Trainer[], used: Set<string>, levelBoost = 0, ageSpreadWeeks = 40): CareerHorse {
  const style: RunningStyle = rng.pick(['front', 'stalker', 'stalker', 'midpack', 'midpack', 'closer'] as const);
  const trainer = rng.pick(trainers);
  // the top owners (冠名) own several times as many horses as the others
  const weights = owners.map((o) => (o.crest ? 5 : 1));
  let pickW = rng.next() * weights.reduce((x, y) => x + y, 0);
  let owner = owners[owners.length - 1]!;
  for (let oi = 0; oi < owners.length; oi++) {
    pickW -= weights[oi]!;
    if (pickW < 0) {
      owner = owners[oi]!;
      break;
    }
  }
  // a top stable (成績上位) has the better horses
  const lvl = CLASS_LEVEL[horseClass] + levelBoost + (owner.policy === 'bigName' ? 2 : 0) + (trainer.style === 'winner' ? 3 : trainer.style === 'closed' ? 1 : 0) + rng.gaussian(0, 2.5);
  const a = (off = 0, sd = 5) => Math.round(Math.max(20, Math.min(98, lvl + off + rng.gaussian(0, sd))));
  const off = { front: [3, 4, -4], stalker: [1, 1, 0], midpack: [0, 0, 2], closer: [0, -2, 6] }[style];
  const peak: HorseAbilities = {
    speed: a(off[0]), acceleration: a(off[1]), endurance: a(0, 7), burst: a(off[2]), power: a(0, 8),
    guts: rng.int(35, 85), handling: rng.int(35, 85), balance: a(0, 8), temperament: rng.int(15, 85),
    pitchAptitude: rng.int(25, 75), strideAptitude: rng.int(25, 75), fatigueResistance: a(-4, 7),
  };
  const growth = rng.pick(['early', 'normal', 'normal', 'late', 'sustained'] as const satisfies readonly GrowthType[]);
  const characters = randomCharacters(new RandomGenerator(`character:ch-${serial}`), style);
  const shaped = shapeByCharacter(peak, { idling: rng.int(5, 75), whipResponse: rng.int(30, 85) }, characters);
  const data: HorseData = {
    id: `ch-${String(serial).padStart(4, '0')}`,
    name: horseName(rng, used, owner.crest),
    sex: rng.pick(['colt', 'filly', 'gelding'] as const),
    age: ageYears,
    coat: rng.pick(['bay', 'bay', 'dark bay', 'chestnut', 'liver chestnut', 'grey', 'black', 'jet black']),
    dataStatus: 'content',
    abilities: shaped.abilities,
    characters,
    aptitudes: {
      surface: { turf: rng.int(55, 95), dirt: rng.int(30, 85) },
      heavyGoing: rng.int(25, 85),
      distance: { min: 1200, max: 2400 },
      runningStyle: style,
    },
    lateralBias: Math.round(rng.gaussian(0, 0.18) * 100) / 100,
    quirks: shaped.quirks,
  };
  return {
    data,
    peak,
    growth,
    ageWeeks0: Math.round(ageYears * 52 + rng.int(0, ageSpreadWeeks)),
    ownerId: owner.id,
    trainerId: trainer.id,
    horseClass,
    record: { starts: 0, wins: 0, places: 0, earnings: 0 },
    fatigue: rng.range(0, 0.3),
    condition: 0.5,
    mainJockeyId: null,
    playerRides: 0,
    retired: false,
  };
}

export interface NewCareerOptions {
  seed: string;
  player: { name: string; skills: JockeyData['skills'] };
  /** AI jockeys (rivals), e.g. the sample AI jockey data. */
  aiJockeys: JockeyData[];
  /** First season on the real programme (Phase 10-C, 2000–2026); absent: the sample calendar. */
  startYear?: number;
  /** 師匠: the stable the player debuts at (default: the first). */
  homeTrainerId?: string;
}

/** Creates the world of a new career (spec §12-1 新人騎手スタート). Deterministic per seed. */
/** The eight stables of a new career: names and personalities are fixed so the start screen can offer them as 師匠 (25 of them). */
export const TRAINER_COUNT = 100;
const STYLE_CYCLE = ['mentor', 'winner', 'closed', 'mentor', 'winner', 'mentor', 'closed', 'winner', 'mentor', 'winner', 'closed', 'mentor'] as const satisfies readonly TrainerStyle[];
/** 美浦 (M) and 栗東 (R) of the 25 stables, mixed across the three personalities. */
const CENTER_PATTERN_25 = 'MRMRRMMRMRRMRMMRRMRMMRRMR';
const CENTER_PATTERN = Array.from({ length: 100 }, (_, i) => (i < 25 ? CENTER_PATTERN_25[i]! : (i * 7 + 3) % 11 < 5 ? 'M' : 'R')).join('');
export const TRAINER_PROFILES: { id: string; name: string; style: TrainerStyle; center: TrainingCenter }[] = Array.from({ length: TRAINER_COUNT }, (_, i) => ({
  id: `tr-${i + 1}`,
  name: `${SURNAMES[i]}厩舎`,
  style: STYLE_CYCLE[i % STYLE_CYCLE.length]!,
  center: CENTER_PATTERN[i] === 'M' ? 'miho' : 'ritto',
}));

/**
 * 登録馬: a career on the real programme starts with 5000 registered horses, as many as a stable world needs for whole days
 * of races (about 24 races a week) with most of the horses resting, training or waiting. By class: more than half have not won.
 */
export const HORSE_PLAN: Record<HorseClass, number> = { maiden: 2000, c1: 1200, c2: 800, c3: 500, open: 500 };
export const SAMPLE_HORSE_PLAN: Record<HorseClass, number> = { maiden: 54, c1: 40, c2: 28, c3: 18, open: 24 };
/** The leading owners: they carry a 冠名 and own most of the good and many of the horses. */
export const TOP_OWNERS = 7;

export function createCareer(o: NewCareerOptions): CareerState {
  const rng = new RandomGenerator(`career:${o.seed}`);
  // trainers are 36 to 69 years old (they retire at 70 at the latest)
  const trainers: Trainer[] = TRAINER_PROFILES.map((t) => ({ ...t, strictness: Math.round(rng.range(0.3, 0.9) * 100) / 100, age0: Math.round(Math.max(36, Math.min(69, rng.gaussian(54, 8))) * 10) / 10 }));
  const home = trainers.find((t) => t.id === o.homeTrainerId) ?? trainers[0]!;
  const owners: Owner[] = OWNER_NAMES.map((s, i) => ({
    id: `ow-${i + 1}`,
    name: `${s}${OWNER_SUFFIX[i % OWNER_SUFFIX.length]}`,
    // the top seven owners (大手の馬主) are the name owners: 冠名 on their horses, a liking for famous jockeys; the others are not
    policy: i < TOP_OWNERS ? ('bigName' as const) : rng.pick(['loyal', 'results', 'results'] as const satisfies readonly OwnerPolicy[]),
    ...(i < TOP_OWNERS ? { crest: OWNER_NAMES[i]! } : {}),
  }));
  const used = new Set<string>();
  let serial = 1;
  const horses: CareerHorse[] = [];
  // the real programme (a start year) runs whole days of races, the sample calendar only three a week
  const sizes = o.startYear !== undefined ? HORSE_PLAN : SAMPLE_HORSE_PLAN;
  const plan: [HorseClass, number][] = [['maiden', sizes.maiden], ['c1', sizes.c1], ['c2', sizes.c2], ['c3', sizes.c3], ['open', sizes.open]];
  const jumpN = (cls: HorseClass) => (o.startYear === undefined ? 0 : cls === 'maiden' ? Math.round(JUMPERS_AT_START * 0.6) : cls === 'open' ? JUMPERS_AT_START - Math.round(JUMPERS_AT_START * 0.6) : 0);
  for (const [cls, n0] of plan) {
    const n = n0 - jumpN(cls); // the jumpers are part of the registered horses
    for (let i = 0; i < n; i++) {
      const age = cls === 'maiden' ? 3 : rng.int(3, 6);
      const boost = cls === 'open' && i < (o.startYear !== undefined ? 60 : 8) ? 5 : 0; // a few genuine G1 horses
      // on the real programme the horses are of every age (a maiden is at most nine months into its three-year-old year: the 未勝利戦 end then)
      const spread = o.startYear === undefined ? 40 : cls === 'maiden' ? 30 : 51;
      horses.push(generateHorse(rng, serial++, cls, age, owners, trainers, used, boost, spread));
    }
  }
  // 障害馬: a few hundred horses run over fences (障害未勝利 / 障害オープン), older than the flat horses
  if (o.startYear !== undefined) {
    for (let i = 0; i < JUMPERS_AT_START; i++) {
      const cls: HorseClass = i < JUMPERS_AT_START * 0.6 ? 'maiden' : 'open';
      const h = generateHorse(rng, serial++, cls, rng.int(4, 7), owners, trainers, used, -2, 51);
      becomeJumper(h, rng);
      horses.push(h);
    }
  }
  // 師匠 (home stable): make sure it has young horses to debut on, whatever the draw gave it
  for (const cls of ['maiden', 'c1'] as const) {
    const have = horses.filter((h) => h.trainerId === home.id && h.horseClass === cls).length;
    const lend = horses.filter((h) => h.trainerId !== home.id && h.horseClass === cls);
    for (let k = have; k < 3 && lend.length > 0; k++) lend.splice(rng.int(0, lend.length - 1), 1)[0]!.trainerId = home.id;
  }
  const jockeys: CareerJockey[] = [
    {
      id: 'player',
      name: o.player.name,
      isPlayer: true,
      age0: 19,
      center: home.center ?? 'miho',
      skills: { ...o.player.skills },
      record: { rides: 0, wins: 0, places: 0, gradedWins: 0, g1Wins: 0, earnings: 0 },
      recentWins: [],
    },
    ...o.aiJockeys.map((j, ji) => {
      const sk = Object.values(j.skills).reduce((a, b) => a + b, 0) / 6;
      const wins = Math.round(Math.max(0, (sk - 40) * 2.2 + rng.gaussian(0, 8)));
      return {
        id: j.id,
        name: j.name,
        isPlayer: false,
        // jockeys are 19 to 59 years old, most of them in their thirties and forties (they retire at 60 at the latest, and often much sooner)
        age0: Math.round(Math.max(19, Math.min(59, rng.gaussian(36, 9))) * 10) / 10,
        center: (ji % 2 === 0 ? 'miho' : 'ritto') as TrainingCenter,
        skills: { ...j.skills },
        ...(j.style ? { style: { ...j.style } } : {}),
        ...(j.silks ? { silks: { ...j.silks } } : {}),
        record: { rides: wins * 8, wins, places: wins * 2, gradedWins: Math.round(wins / 12), g1Wins: Math.round(wins / 40), earnings: wins * 900 },
        // spread last season's wins over the 52 weeks before the career starts
        recentWins: Array.from({ length: wins }, () => -rng.int(1, 52)),
      } satisfies CareerJockey;
    }),
  ];
  // 主戦: most good horses have a regular jockey (a name rider of their stable's centre where there is one); the player earns such rides
  const ranked = [...jockeys.filter((j) => !j.isPlayer)].sort((a, b) => b.record.wins - a.record.wins);
  for (const h of horses) {
    const share = h.horseClass === 'open' ? 0.7 : h.horseClass === 'c3' ? 0.55 : h.horseClass === 'c2' ? 0.4 : 0.25;
    if (!rng.chance(share)) continue;
    const centre = trainers.find((t) => t.id === h.trainerId)?.center;
    const pool = ranked.filter((j) => j.center === centre);
    const from = pool.length > 0 && rng.chance(0.7) ? pool : ranked;
    // the better the horse the better the jockey: from the top of the list for a good horse, anywhere for a poor one
    const span = Math.max(8, Math.floor(from.length * (h.horseClass === 'open' ? 0.35 : h.horseClass === 'c3' ? 0.55 : 1)));
    h.mainJockeyId = from[rng.int(0, span - 1)]!.id;
  }
  // Top open horses already have established AI main jockeys.
  const topAi = [...jockeys.filter((j) => !j.isPlayer)].sort((a, b) => b.record.wins - a.record.wins).slice(0, 8);
  horses
    .filter((h) => h.horseClass === 'open')
    .slice(0, 8)
    .forEach((h, i) => (h.mainJockeyId = topAi[i % topAi.length]!.id));
  return {
    version: CAREER_VERSION,
    seed: o.seed,
    week: 0,
    playerId: 'player',
    homeTrainerId: home.id,
    knownTrainers: [home.id],
    introductions: [],
    jockeys,
    horses,
    trainers,
    owners,
    trust: {
      trainers: Object.fromEntries(trainers.map((t) => [t.id, t.id === home.id ? 60 : 30])),
      owners: Object.fromEntries(owners.map((w) => [w.id, 30])),
    },
    races: [],
    offers: [],
    done: [],
    history: [],
    achievements: [],
    rivalry: Object.fromEntries(o.aiJockeys.map((j) => [j.id, { score: 0, ahead: 0, behind: 0 }])),
    nextHorseSerial: serial,
    ...(o.startYear ? { startYear: o.startYear } : {}),
  };
}
