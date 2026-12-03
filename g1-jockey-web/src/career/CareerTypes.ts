import type { Going } from '../core/Types';
import type { HorseAbilities } from '../horse/HorseAttributes';
import type { HorseData } from '../horse/HorseEntity';
import type { JockeySkills } from '../jockey/JockeySkills';
import type { JockeyStyle } from '../jockey/JockeyEntity';
import type { JockeySilks } from '../jockey/Silks';

/** Race classes from maiden to G1 (未勝利 → 1勝 → 2勝 → 3勝 → OP → G3 → G2 → G1). */
export type RaceClass = 'maiden' | 'c1' | 'c2' | 'c3' | 'open' | 'g3' | 'g2' | 'g1';
export const RACE_CLASSES: readonly RaceClass[] = ['maiden', 'c1', 'c2', 'c3', 'open', 'g3', 'g2', 'g1'];
export const RACE_CLASS_LABEL: Record<RaceClass, string> = {
  maiden: '未勝利', c1: '1勝クラス', c2: '2勝クラス', c3: '3勝クラス', open: 'オープン', g3: 'GⅢ', g2: 'GⅡ', g1: 'GⅠ',
};
export const isGraded = (c: RaceClass) => c === 'g1' || c === 'g2' || c === 'g3';
/** Horse classes (a horse's own class; graded races are run by open-class horses). */
export type HorseClass = 'maiden' | 'c1' | 'c2' | 'c3' | 'open';
export const PRIZE: Record<RaceClass, number> = { maiden: 550, c1: 800, c2: 1100, c3: 1500, open: 2400, g3: 4000, g2: 6000, g1: 15000 }; // 万円, winner

export type GrowthType = 'early' | 'normal' | 'late' | 'sustained';
export const GROWTH_LABEL: Record<GrowthType, string> = { early: '早熟', normal: '普通', late: '晩成', sustained: '持続' };

export interface Record_ {
  starts: number;
  wins: number;
  places: number; // 2nd–3rd
  earnings: number;
}

export interface CareerHorse {
  data: HorseData;
  /** Abilities at peak; current abilities = peak × growth factor (HorseDevelopment). */
  peak: HorseAbilities;
  growth: GrowthType;
  /** Age in weeks at career week 0. */
  ageWeeks0: number;
  ownerId: string;
  trainerId: string;
  horseClass: HorseClass;
  record: Record_;
  /** 0..1 — races raise it, rest lowers it; trainers do not run a tired horse. */
  fatigue: number;
  /** 0..1, 0.5 normal (調子). */
  condition: number;
  /** 主戦騎手 */
  mainJockeyId: string | null;
  /** Consecutive rides by the player on this horse. */
  playerRides: number;
  retired: boolean;
  /** 障害馬: runs over fences (障害未勝利 → 障害オープン), never in flat races. */
  jumper?: boolean;
  /** 予後不良: the horse was lost in a race accident (it is also retired). */
  fatal?: boolean;
  /** 進言: what the connections agreed to after the jockey's suggestion (see Suggestions.ts). */
  plan?: HorsePlan;
}

export type SuggestionKind = 'rest' | 'shorter' | 'longer' | 'graded' | 'front' | 'settle' | 'closer';
export interface HorsePlan {
  /** The week it was agreed. */
  week: number;
  /** Not entered in a race before this week. */
  restUntil?: number;
  /** Next entry at a shorter / longer distance than the last. */
  distance?: 'shorter' | 'longer';
  /** Next entry in a graded race (open-class horses). */
  graded?: boolean;
  /** The instruction for the next race. */
  tactic?: Instruction;
}
export interface SuggestionRecord {
  week: number;
  horseId: string;
  kind: SuggestionKind;
  accepted: boolean;
}

export type OwnerPolicy = 'loyal' | 'results' | 'bigName';
export const OWNER_POLICY_LABEL: Record<OwnerPolicy, string> = { loyal: '信頼重視', results: '結果重視', bigName: '有名騎手志向' };

/** 栗東・美浦: where a stable and a jockey are based (関東 / 関西). */
export type TrainingCenter = 'miho' | 'ritto';
export const CENTER_LABEL: Record<TrainingCenter, string> = { miho: '美浦', ritto: '栗東' };
/** The race courses nearest each centre; stables send their horses there first. */
export const CENTER_VENUES: Record<TrainingCenter, string[]> = { miho: ['tokyo', 'nakayama', 'fukushima', 'niigata'], ritto: ['kyoto', 'hanshin', 'chukyo', 'kokura'] };

/** 調教師の個性: how a stable treats a young jockey. Absent (older saves) = 'winner'-like neutral. */
export type TrainerStyle = 'mentor' | 'winner' | 'closed';
export const TRAINER_STYLE: Record<TrainerStyle, { label: string; blurb: string }> = {
  mentor: { label: '育てる人', blurb: '新人を積極的に乗せ、気にかけてくれる。信頼が貯まりやすく、ほかの厩舎にも名前を広めてくれる。馬は並。' },
  winner: { label: '成績上位', blurb: '強い馬が揃う名門。新人には条件戦の一部しか任せず、重賞の依頼には実績が要る。' },
  closed: { label: '乗せない人', blurb: '新人はなかなか乗せてくれない。信頼を勝ち取れば別。最初は依頼が少なく、苦労する。' },
};

export interface Trainer {
  id: string;
  name: string;
  style?: TrainerStyle;
  center?: TrainingCenter;
  /** Age at career week 0 (absent in older saves). */
  age0?: number;
  /** 引退: no longer trains (its horses moved to other stables). */
  retired?: boolean;
  retiredWeek?: number;
  /** How strictly instructions are expected to be followed (0..1). */
  strictness: number;
}

export interface Owner {
  id: string;
  name: string;
  policy: OwnerPolicy;
  /** 冠名: the prefix a well-known owner puts on most of its horses' names (e.g. ミラクル → ミラクルアオバ). */
  crest?: string;
}

export interface JockeyRecord {
  rides: number;
  wins: number;
  places: number;
  gradedWins: number;
  g1Wins: number;
  earnings: number;
}

export interface CareerJockey {
  id: string;
  name: string;
  isPlayer: boolean;
  skills: JockeySkills;
  style?: JockeyStyle;
  /** 勝負服; optional so saves from before Phase 8-3 load unchanged. */
  silks?: JockeySilks;
  /** 所属: 美浦 or 栗東 (absent in older saves). */
  center?: TrainingCenter;
  /** Age at career week 0 (absent in older saves). */
  age0?: number;
  /** 引退: no longer rides. */
  retired?: boolean;
  retiredWeek?: number;
  record: JockeyRecord;
  /** Wins in the last 52 weeks (for reputation). */
  recentWins: number[];
}

export type Instruction = 'front' | 'settle' | 'closer' | 'free';
export const INSTRUCTION_LABEL: Record<Instruction, string> = {
  front: '前目で運んでほしい',
  settle: '折り合い重視で',
  closer: '後ろから脚を溜めて',
  free: '任せる',
};

export interface CareerRace {
  id: string;
  /** Race number of the day (1R–12R), when the race comes from the real programme. */
  raceNo?: number;
  /** 障害: a steeplechase (only jumpers run in it). */
  jump?: boolean;
  week: number;
  name: string;
  raceClass: RaceClass;
  courseId: string;
  distance: number;
  going: Going;
  /** Horse ids, gate order. */
  horseIds: string[];
  /** Jockey per horse (same order). */
  jockeyIds: string[];
  /** Trainer instructions per horse (same order). */
  instructions: Instruction[];
  seed: string;
  /** Real programme races (Phase 10-C; absent in older saves): venue, date, printed class. */
  venueId?: string;
  date?: string;
  label?: string;
}

export interface Offer {
  raceId: string;
  horseId: string;
  status: 'open' | 'accepted' | 'declined';
}

export interface RideHistoryEntry {
  week: number;
  raceId: string;
  raceName: string;
  raceClass: RaceClass;
  horseId: string;
  horseName: string;
  place: number;
  fieldSize: number;
  evaluation: number | null;
  trainerTrustDelta: number;
  ownerTrustDelta: number;
  instructionFollowed: boolean | null;
  auto: boolean;
  /** Metres; absent in older saves. */
  distance?: number;
}

export interface CareerState {
  version: number;
  seed: string;
  week: number;
  playerId: string;
  /** The stable the player belongs to (所属厩舎): it gives its apprentice chances. */
  homeTrainerId: string;
  jockeys: CareerJockey[];
  horses: CareerHorse[];
  trainers: Trainer[];
  owners: Owner[];
  /** Player's trust with each trainer / owner, 0..100. */
  trust: { trainers: Record<string, number>; owners: Record<string, number> };
  /** This week's races and the player's offers. */
  races: CareerRace[];
  offers: Offer[];
  /** Race ids already run this week. */
  done: string[];
  history: RideHistoryEntry[];
  achievements: { id: string; week: number }[];
  /** Rivalry score with each AI jockey (head-to-head intensity). */
  rivalry: Record<string, { score: number; ahead: number; behind: number }>;
  /** Fixed per-career for the next new-horse crop etc. */
  nextHorseSerial: number;
  /** Season of week 0 when the career runs on the real programme (Phase 10-C); absent: sample calendar. */
  startYear?: number;
  /** 目標: the goals the player pinned (see Goals.ts); absent = the suggested ones. */
  pinnedGoals?: string[];
  /** Goals reached, with the week. */
  goalsDone?: { id: string; week: number }[];
  /** 知り合った調教師: only these stables (and the player's 主戦 horses) book the player. 所属厩舎 first. Absent in older saves = everyone. */
  knownTrainers?: string[];
  /** When each stable began to send offers. */
  introductions?: { trainerId: string; week: number }[];
  /** リーディング: wins and earnings of each jockey in the running season, and the finished seasons (see Leading.ts). */
  leading?: { season: number; stats: Record<string, { rides: number; wins: number; graded: number; earnings: number }> };
  leadingHistory?: { season: number; jockeyId: string; name: string; wins: number; playerRank: number; playerWins: number }[];
  /** 騎乗停止: jockey id → the first week they may ride again. */
  suspensions?: Record<string, number>;
  /** 進言 the player has made (latest last, at most 40). */
  suggestions?: SuggestionRecord[];
  /** Where the player chose to ride on each date of the running week (date → venue); the default is worked out. */
  venueChoice?: Record<string, string>;
  /** Retirements and debuts of jockeys and trainers (latest last, at most 80). */
  staffLog?: { week: number; kind: 'jockey-retire' | 'trainer-retire' | 'jockey-debut' | 'trainer-debut'; name: string; age: number }[];
  nextStaffSerial?: number;
  /** 負傷 (a fall): jockey id → the first week they may ride again. */
  injured?: Record<string, number>;
  /** Race accidents of the career (latest last, at most 60): 落馬・競走中止・予後不良・負傷. */
  accidentLog?: { week: number; raceName: string; horseName: string; jockeyName: string; fatal: boolean; injuryWeeks: number; mine: boolean }[];
  /** Index of the player's current rank (Goals.ts RANKS), kept to notice a rank-up. */
  rank?: number;
}

export const WEEKS_PER_YEAR = 52;
export const yearOf = (week: number) => Math.floor(week / WEEKS_PER_YEAR) + 1;
export const weekOfYear = (week: number) => (week % WEEKS_PER_YEAR) + 1;
