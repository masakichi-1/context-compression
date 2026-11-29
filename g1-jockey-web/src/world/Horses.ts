import { RandomGenerator } from '../core/RandomGenerator';
import { randomCharacters, shapeByCharacter, type CharacterId } from '../horse/HorseCharacter';
import { abilitiesFromRating, type RunningStyle } from '../horse/HorseAttributes';
import type { HorseData } from '../horse/HorseEntity';
import type { GrowthType } from '../career/CareerTypes';
import type { Center } from './People';

/**
 * The horses of the world (Phase 10-C). Every horse has one hidden peak `rating` (0..100) that the
 * quick race model and the 3D race both use; the form on a race day is the rating times a growth
 * curve of its age. Fictional horses are generated in yearly crops from fictional sires and dams;
 * historical horses (the real GI winners 2000–2026) join the crop of their year of birth with a
 * rating taken from what they won, and keep only their real name, sex, year of birth, coat and
 * parents' names (shown, not bred from).
 */
export type WorldSex = 'colt' | 'filly' | 'gelding';
export type HorseStatus = 'unraced' | 'active' | 'retired' | 'stallion' | 'broodmare';

export interface HistoricalInfo {
  /** GI wins of the real horse: year and race code. */
  g1: { year: number; code: string; surface: string | null; distance: number | null }[];
  sire: string;
  dam: string;
}

export interface WorldHorse {
  id: string;
  name: string;
  sex: WorldSex;
  birthYear: number;
  /** 毛色 (鹿毛, 黒鹿毛, 青鹿毛, 青毛, 栗毛, 栃栗毛, 芦毛, 白毛). */
  coat: string;
  center: Center;
  trainerId: string;
  /** Peak ability 0..100 (hidden). */
  rating: number;
  growth: GrowthType;
  /** 0..100 */
  turf: number;
  dirt: number;
  /** Aptitude for jump racing 0..100. */
  jump: number;
  /** Best distance (m) and how far from it the horse still runs well (m, one sigma). */
  bestDistance: number;
  distanceRange: number;
  style: RunningStyle;
  /** 個性: absent on a world horse made earlier, then drawn from its id (see toHorseData). */
  characters?: CharacterId[];
  sireId: string | null;
  damId: string | null;
  historical: HistoricalInfo | null;
  status: HorseStatus;
  /** Moved to jump racing. */
  jumper: boolean;
  debutDate: string | null;
  retiredYear: number | null;
  starts: number;
  wins: number;
  /** 収得賞金 (万円), decides the class. */
  earnings: number;
  /** 本賞金 won in total (万円). */
  prizeMoney: number;
  gradedWins: number;
  g1Wins: number;
  /** Wins over jumps (障害未勝利 → 障害オープン). */
  jumpWins: number;
  lastRun: string | null;
  /** Earliest date of the next start (rest after a race, or the debut). */
  nextReady: string | null;
  /** 0..1, rises with races, falls with rest. */
  fatigue: number;
}

export const COAT_SHARE: [string, number][] = [
  ['鹿毛', 0.38], ['黒鹿毛', 0.18], ['栗毛', 0.21], ['芦毛', 0.08], ['青鹿毛', 0.08], ['栃栗毛', 0.04], ['青毛', 0.025], ['白毛', 0.005],
];

// katakana words for fictional names: two joined, at most 9 characters as JRA allows
const WORDS = (
  'アオバ アカツキ アスター イブキ ウインド エール オーロラ カゼ カグラ キララ クオン グラン コハク サザナミ シグレ シロガネ スバル セイラン ' +
  'ソラ タイガ チトセ ツバサ テンクウ ナギサ ハヤテ ヒカリ フブキ ホシ マツリ ミナモ ムサシ メイゲツ ヤマト ユウナギ ライジン リュウセイ ' +
  'ルミナス レイメイ ワカバ アルカス ベルナ ノクス セレス ヴェルデ ロッソ ネーヴェ ソレイユ リュンヌ ボルト アロー ノヴァ ブレイブ ' +
  'クラウン ハート ロード ウイング ダンサー ソング ビート リズム フレア ストーム ナイト ドリーム エース ステラ ルーチェ カノン ミライ ' +
  'ノゾミ カナタ ヒメ オウ マル ジョウ ゴウ フォース ライト ローズ リリー メロディ ブリーズ スマイル ラン ダッシュ アイ アキ アサ ' +
  'アマネ アヤメ イザナ イロハ ウタ ウミ エニシ オボロ カエデ カスミ カリン キズナ キボウ キョウ クレハ ケヤキ コトハ サクヤ サツキ ' +
  'シオン シズク スイセイ スズラン セツナ ソウゲン タカネ タチバナ ツキ ツムギ トキ トモエ ナツメ ニジ ノア ハク ハルカ ヒスイ フウガ ' +
  'ホムラ ミカゲ ミズキ ミツバ ムツキ メグリ モミジ ヤエ ユキ ユメ ヨイ ラクヨウ リン ルリ レン ワダチ アーク アクア アトラス アポロ ' +
  'イリス ヴィータ エクラ エトワール オルカ カイト ガイア カルマ ギフト クイーン グレイス ケルン コスモ コメット サーガ サファイア ' +
  'シエル ジェイド シャイン スカイ ストロング スピカ セイバー ゼファー ソニック ターン ダイヤ タクト チェイス ティアラ デューク ' +
  'トパーズ トリガー ネオ ノーブル パール ハーモニー バロン ピース ファイン フェアリー プライド ブルーム フロンティア ヘリオス ベガ ' +
  'ボヤージュ マーチ マジック ミスト ミラージュ メテオ モナーク ユニバース ラピス リーフ リバティ ルナ レガシー ロータス ワルツ'
).split(' ');
const SYL = ['ア', 'カ', 'サ', 'タ', 'ナ', 'ハ', 'マ', 'ラ', 'キ', 'シ', 'ミ', 'リ', 'ク', 'ス', 'ル', 'レ', 'コ', 'ト', 'ノ', 'ロ'];

/** A fictional katakana name, unique against `used` (which also holds every real horse's name). */
export function horseName(rng: RandomGenerator, used: Set<string>): string {
  for (let i = 0; ; i++) {
    let s = rng.pick(WORDS) + rng.pick(WORDS);
    if (i > 40) s = rng.pick(WORDS) + Array.from({ length: rng.int(1, 3) }, () => rng.pick(SYL)).join('') + rng.pick(WORDS).slice(0, 2);
    if (s.length >= 3 && s.length <= 9 && !used.has(s)) {
      used.add(s);
      return s;
    }
  }
}

function pickCoat(rng: RandomGenerator): string {
  let u = rng.next();
  for (const [c, p] of COAT_SHARE) {
    if ((u -= p) < 0) return c;
  }
  return '鹿毛';
}

const clamp = (v: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, v));
/** Mean best distance of the crops (the 2026 flat races average 1,641 m). */
const DIST_MEAN = 1650;

/**
 * Form as a share of the peak at a fractional age (years since 1 January of the year of birth).
 * 早熟 peaks at 3 and fades from 5, 普通 at 4–5, 晩成 at 5–6, 持続 holds from 4 to 7.
 */
export function growthFactor(growth: GrowthType, age: number): number {
  const curve: Record<GrowthType, [number, number][]> = {
    early: [[2, 0.9], [3, 1], [4.5, 0.99], [5.5, 0.93], [7, 0.84], [9, 0.74]],
    normal: [[2, 0.85], [3, 0.95], [4, 1], [5.5, 1], [6.5, 0.94], [8, 0.85], [10, 0.75]],
    late: [[2, 0.8], [3, 0.9], [4, 0.96], [5, 1], [6.5, 1], [7.5, 0.94], [10, 0.8]],
    sustained: [[2, 0.85], [3, 0.95], [4, 1], [7, 0.99], [8, 0.93], [10, 0.82]],
  };
  const c = curve[growth];
  if (age <= c[0]![0]) return c[0]![1];
  for (let i = 1; i < c.length; i++) {
    const [a1, f1] = c[i]!;
    const [a0, f0] = c[i - 1]!;
    if (age <= a1) return f0 + ((f1 - f0) * (age - a0)) / (a1 - a0);
  }
  return c[c.length - 1]![1];
}

/** Fractional age on a date (modern age: completed years on 1 January, plus the part of the year). */
export function ageOn(h: Pick<WorldHorse, 'birthYear'>, date: string): number {
  const y = Number(date.slice(0, 4));
  const doy = (Date.parse(`${date}T00:00:00Z`) - Date.parse(`${y}-01-01T00:00:00Z`)) / 86_400_000;
  return y - h.birthYear + doy / 365;
}

/** Ability on a race day before course and distance fit (0..100). */
export function formOn(h: WorldHorse, date: string): number {
  return h.rating * growthFactor(h.growth, ageOn(h, date));
}

/** How well a race suits a horse (multiplier ~0.75..1). */
export function suitability(h: WorldHorse, surface: 'turf' | 'dirt' | 'jump', distance: number): number {
  const surf = surface === 'jump' ? h.jump : surface === 'turf' ? h.turf : h.dirt;
  const dd = (distance - h.bestDistance) / h.distanceRange;
  const dist = surface === 'jump' ? 1 : Math.exp(-0.5 * dd * dd);
  return (0.82 + 0.18 * (surf / 100)) * (0.88 + 0.12 * dist);
}

export interface Parent {
  id: string;
  rating: number;
  turf: number;
  dirt: number;
  bestDistance: number;
}

/** A world horse's characters: the ones it has, or a fixed draw from its id. */
export function worldCharacters(h: Pick<WorldHorse, 'id' | 'style' | 'characters'>): CharacterId[] {
  return h.characters?.length ? h.characters : randomCharacters(new RandomGenerator(`character:${h.id}`), h.style);
}

export interface CropOptions {
  birthYear: number;
  size: number;
  sires: Parent[];
  dams: Parent[];
  /** Mean rating of the parents bred from (so that the population does not drift). */
  sireMean: number;
  damMean: number;
  trainers: { id: string; center: Center; quality: number }[];
  used: Set<string>;
  serial: () => number;
}

/** A year's crop of fictional foals. */
export function createCrop(rng: RandomGenerator, o: CropOptions): WorldHorse[] {
  const out: WorldHorse[] = [];
  // better stables get better yearlings: sort trainers by quality and draw with that weight
  const tw = o.trainers.map((t) => ({ t, w: 0.5 + t.quality / 50 }));
  const tsum = tw.reduce((a, b) => a + b.w, 0);
  const pickTrainer = (rating: number) => {
    // a strong foal goes to a stronger stable more often
    for (let k = 0; k < 3; k++) {
      let u = rng.next() * tsum;
      for (const { t, w } of tw) {
        if ((u -= w) < 0) {
          if (k === 2 || Math.abs(t.quality - rating) < 30 || rng.chance(0.3)) return t;
          break;
        }
      }
    }
    return rng.pick(o.trainers);
  };
  for (let i = 0; i < o.size; i++) {
    const sire = o.sires.length ? rng.pick(o.sires) : null;
    const dam = o.dams.length ? rng.pick(o.dams) : null;
    const mean = 47 + (sire ? 0.3 * (sire.rating - o.sireMean) : 0) + (dam ? 0.2 * (dam.rating - o.damMean) : 0);
    const rating = Math.round(clamp(rng.gaussian(mean, 10.5), 10, 99) * 10) / 10;
    const turfBias = (sire ? (sire.turf - sire.dirt) / 2 : 0) * 0.5 + rng.gaussian(0, 18);
    // best distances spread like the programme's races (flat: mean about 1,640 m; dirt horses a little shorter)
    const parents = sire ? (sire.bestDistance + (dam?.bestDistance ?? DIST_MEAN)) / 2 : DIST_MEAN;
    const best = clamp(Math.round((parents * 0.5 + rng.gaussian(DIST_MEAN, 330) * 0.5 + turfBias * 4) / 100) * 100, 1000, 3400);
    const style: RunningStyle = best <= 1400 ? rng.pick(['front', 'front', 'stalker', 'stalker', 'midpack'] as const) : rng.pick(['front', 'stalker', 'stalker', 'midpack', 'midpack', 'closer'] as const);
    const sex: WorldSex = rng.chance(0.5) ? 'colt' : 'filly';
    const tr = pickTrainer(rating);
    out.push({
      id: `h${o.birthYear}-${o.serial()}`,
      name: horseName(rng, o.used),
      sex,
      birthYear: o.birthYear,
      coat: pickCoat(rng),
      center: tr.center,
      trainerId: tr.id,
      rating,
      growth: rng.pick(['early', 'normal', 'normal', 'late', 'sustained'] as const),
      turf: Math.round(clamp(65 + turfBias, 15, 100)),
      dirt: Math.round(clamp(65 - turfBias, 15, 100)),
      jump: Math.round(clamp(rng.gaussian(45, 18), 5, 100)),
      bestDistance: best,
      distanceRange: Math.round(clamp(rng.gaussian(420, 90), 220, 700)),
      style,
      sireId: sire?.id ?? null,
      damId: dam?.id ?? null,
      historical: null,
      status: 'unraced',
      jumper: false,
      debutDate: null,
      retiredYear: null,
      starts: 0,
      wins: 0,
      earnings: 0,
      prizeMoney: 0,
      gradedWins: 0,
      g1Wins: 0,
      jumpWins: 0,
      lastRun: null,
      nextReady: null,
      fatigue: 0,
    });
  }
  return out;
}

/** Fictional foundation sires and dams for the first crops of a world. */
export function foundationParents(rng: RandomGenerator, n: number, kind: 'sire' | 'dam'): Parent[] {
  return Array.from({ length: n }, (_, i) => {
    const t = rng.gaussian(0, 18);
    return {
      id: `${kind}-f${i + 1}`,
      rating: Math.round(clamp(kind === 'sire' ? rng.gaussian(80, 5) : rng.gaussian(58, 9), 30, 95)),
      turf: Math.round(clamp(65 + t)),
      dirt: Math.round(clamp(65 - t)),
      bestDistance: clamp(Math.round(rng.gaussian(DIST_MEAN, 330) / 100) * 100, 1000, 3200),
    };
  });
}

/**
 * The horse as the race engine's HorseData on a date: the 12 abilities spread around one level
 * from the form, shaped by the running style (as the career generator does).
 */
export function toHorseData(h: WorldHorse, date: string, atPeak = false): HorseData {
  const rng = new RandomGenerator(`horse-data:${h.id}`);
  const rating = atPeak ? h.rating : formOn(h, date);
  const abilities = abilitiesFromRating(rating, h.style, h.bestDistance, rng);
  const age = Number(date.slice(0, 4)) - h.birthYear;
  const sex = h.sex === 'filly' && age >= 5 ? 'mare' : h.sex === 'colt' && age >= 5 ? 'horse' : h.sex;
  const characters = worldCharacters(h);
  const shaped = shapeByCharacter(abilities, { idling: rng.int(5, 75), whipResponse: rng.int(30, 85) }, characters);
  return {
    id: h.id,
    name: h.name,
    sex,
    age,
    coat: h.coat,
    dataStatus: 'content',
    abilities: shaped.abilities,
    rating: Math.round(rating),
    characters,
    aptitudes: {
      surface: { turf: h.turf, dirt: h.dirt },
      heavyGoing: rng.int(25, 85),
      distance: { min: Math.max(1000, h.bestDistance - h.distanceRange), max: h.bestDistance + h.distanceRange },
      runningStyle: h.style,
    },
    lateralBias: Math.round(rng.gaussian(0, 0.18) * 100) / 100,
    quirks: shaped.quirks,
  };
}
