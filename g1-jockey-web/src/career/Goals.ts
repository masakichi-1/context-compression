import { g1CodeOf } from '../world/Program';
import { bestLeadingRank } from './Leading';
import type { CareerJockey, CareerState } from './CareerTypes';

/**
 * 騎手ランクと目標 (Phase 10-G). Everything is worked out from the player's record and ride history, so nothing
 * here changes how a race or the AI behaves. The rewards are small and shown: the owner's and trainer's trust rise
 * on a graded win, a trophy goes on the shelf, and a rank-up or a reached goal is announced.
 */
export interface Rank {
  label: string;
  /** What it takes, as a sentence. */
  need: string;
  test: (r: CareerJockey['record']) => boolean;
}

export const RANKS: Rank[] = [
  { label: '見習い', need: 'デビューしたばかり', test: () => true },
  { label: '新進', need: '通算3勝', test: (r) => r.wins >= 3 },
  { label: '中堅', need: '通算10勝', test: (r) => r.wins >= 10 },
  { label: '実力派', need: '通算30勝', test: (r) => r.wins >= 30 },
  { label: '重賞ジョッキー', need: '重賞を1勝', test: (r) => r.gradedWins >= 1 },
  { label: '一流', need: '重賞3勝 または GⅠ1勝', test: (r) => r.gradedWins >= 3 || r.g1Wins >= 1 },
  { label: '名手', need: 'GⅠ3勝', test: (r) => r.g1Wins >= 3 },
  { label: '超一流', need: 'GⅠ6勝', test: (r) => r.g1Wins >= 6 },
  { label: 'トップジョッキー', need: 'GⅠ10勝', test: (r) => r.g1Wins >= 10 },
];

export function rankIndex(r: CareerJockey['record']): number {
  let k = 0;
  RANKS.forEach((x, i) => {
    if (x.test(r)) k = i;
  });
  return k;
}

/** The GI races (flat) with the short name shown on the shelf. */
export const G1_SLOTS: { code: string; name: string }[] = [
  { code: 'feb', name: 'フェブラリーS' },
  { code: 'takamatsu', name: '高松宮記念' },
  { code: 'osaka', name: '大阪杯' },
  { code: 'ouka', name: '桜花賞' },
  { code: 'satsuki', name: '皐月賞' },
  { code: 'haruten', name: '天皇賞（春）' },
  { code: 'nmc', name: 'NHKマイルC' },
  { code: 'victoria', name: 'ヴィクトリアマイル' },
  { code: 'oaks', name: 'オークス' },
  { code: 'derby', name: '日本ダービー' },
  { code: 'yasuda', name: '安田記念' },
  { code: 'takara', name: '宝塚記念' },
  { code: 'sprint', name: 'スプリンターズS' },
  { code: 'shuka', name: '秋華賞' },
  { code: 'kikka', name: '菊花賞' },
  { code: 'akiten', name: '天皇賞（秋）' },
  { code: 'eliza', name: 'エリザベス女王杯' },
  { code: 'mile', name: 'マイルCS' },
  { code: 'jc', name: 'ジャパンC' },
  { code: 'jcd', name: 'チャンピオンズC' },
  { code: 'hjf', name: '阪神JF' },
  { code: 'afs', name: '朝日杯FS' },
  { code: 'hopeful', name: 'ホープフルS' },
  { code: 'arima', name: '有馬記念' },
];

/** GI codes the player has won, from the ride history. */
export function g1Won(s: CareerState): Set<string> {
  const out = new Set<string>();
  for (const h of s.history) if (h.place === 1 && h.raceClass === 'g1') {
    const c = g1CodeOf(h.raceName);
    if (c) out.add(c);
  }
  return out;
}

const player = (s: CareerState) => s.jockeys.find((j) => j.id === s.playerId)!;
const sprintGraded = (s: CareerState) => s.history.filter((h) => h.place === 1 && ['g1', 'g2', 'g3'].includes(h.raceClass) && (h.distance ?? 9999) <= 1400).length;

export interface GoalDef {
  id: string;
  label: string;
  /** Larger = harder; the suggestions go easiest first. */
  tier: 1 | 2 | 3;
  desc: string;
  progress: (s: CareerState) => { cur: number; target: number };
}

const need = (codes: string[]) => (s: CareerState) => {
  const w = g1Won(s);
  return { cur: codes.filter((c) => w.has(c)).length, target: codes.length };
};

export const GOALS: GoalDef[] = [
  { id: 'rank-regular', label: '中堅ジョッキーになる', tier: 1, desc: '通算10勝してランクを「中堅」へ。', progress: (s) => ({ cur: Math.min(10, player(s).record.wins), target: 10 }) },
  { id: 'first-graded', label: '重賞を勝つ', tier: 1, desc: 'GⅢ・GⅡ・GⅠのどれかを勝ちます。', progress: (s) => ({ cur: Math.min(1, player(s).record.gradedWins), target: 1 }) },
  { id: 'wins-30', label: '通算30勝', tier: 1, desc: '実力派の仲間入り。', progress: (s) => ({ cur: Math.min(30, player(s).record.wins), target: 30 }) },
  { id: 'first-g1', label: 'GⅠを勝つ', tier: 2, desc: '初めてのGⅠ制覇。ランクは「一流」へ。', progress: (s) => ({ cur: Math.min(1, player(s).record.g1Wins), target: 1 }) },
  { id: 'graded-5', label: '重賞を5勝', tier: 2, desc: 'GⅢ・GⅡ・GⅠの勝ち星を5つ。', progress: (s) => ({ cur: Math.min(5, player(s).record.gradedWins), target: 5 }) },
  { id: 'sprint-5', label: '短距離重賞を5勝', tier: 2, desc: '1400m以下の重賞を5勝。', progress: (s) => ({ cur: Math.min(5, sprintGraded(s)), target: 5 }) },
  { id: 'g1-3', label: 'GⅠを3勝', tier: 2, desc: 'ランクは「名手」へ。', progress: (s) => ({ cur: Math.min(3, player(s).record.g1Wins), target: 3 }) },
  { id: 'sprint-g1', label: '短距離GⅠ制覇', tier: 2, desc: '高松宮記念とスプリンターズSを勝つ。', progress: need(['takamatsu', 'sprint']) },
  { id: 'grand-prix', label: 'グランプリ連覇', tier: 2, desc: '宝塚記念と有馬記念を勝つ。', progress: need(['takara', 'arima']) },
  { id: 'leading-10', label: 'リーディング10位以内', tier: 2, desc: '1年の勝ち星の順位で、全騎手の10位以内に入る（年の終わりに決まります）。', progress: (s) => ({ cur: (bestLeadingRank(s) ?? 99) <= 10 ? 1 : 0, target: 1 }) },
  { id: 'leading-1', label: 'リーディングジョッキー', tier: 3, desc: '1年の勝ち星で全騎手の1位になる。', progress: (s) => ({ cur: bestLeadingRank(s) === 1 ? 1 : 0, target: 1 }) },
  { id: 'triple-crown', label: '牡馬三冠', tier: 3, desc: '皐月賞・日本ダービー・菊花賞を勝つ。', progress: need(['satsuki', 'derby', 'kikka']) },
  { id: 'filly-crown', label: '牝馬三冠', tier: 3, desc: '桜花賞・オークス・秋華賞を勝つ。', progress: need(['ouka', 'oaks', 'shuka']) },
  { id: 'autumn-three', label: '秋の古馬三冠', tier: 3, desc: '天皇賞（秋）・ジャパンC・有馬記念を勝つ。', progress: need(['akiten', 'jc', 'arima']) },
  { id: 'miler', label: 'マイル王', tier: 3, desc: '安田記念とマイルCSを勝つ。', progress: need(['yasuda', 'mile']) },
  { id: 'top', label: 'トップジョッキーになる', tier: 3, desc: 'GⅠ10勝。全騎手の頂点へ。', progress: (s) => ({ cur: Math.min(10, player(s).record.g1Wins), target: 10 }) },
  { id: 'all-g1', label: '平地GⅠ全制覇', tier: 3, desc: `${G1_SLOTS.length}のGⅠをすべて勝つ。`, progress: need(G1_SLOTS.map((g) => g.code)) },
];

export const goalById = (id: string) => GOALS.find((g) => g.id === id);
export const goalDone = (g: GoalDef, s: CareerState) => {
  const p = g.progress(s);
  return p.cur >= p.target;
};

/** The goals shown first: the ones the player pinned, else the three easiest not yet reached. */
export function activeGoals(s: CareerState): GoalDef[] {
  const done = new Set((s.goalsDone ?? []).map((d) => d.id));
  const pinned = (s.pinnedGoals ?? []).map(goalById).filter((g): g is GoalDef => !!g);
  if (pinned.length) return pinned;
  return GOALS.filter((g) => !done.has(g.id) && !goalDone(g, s)).slice(0, 3);
}

/** Records goals newly reached; returns their ids. */
export function checkGoals(s: CareerState): string[] {
  s.goalsDone ??= [];
  const have = new Set(s.goalsDone.map((d) => d.id));
  const fresh = GOALS.filter((g) => !have.has(g.id) && goalDone(g, s)).map((g) => g.id);
  for (const id of fresh) s.goalsDone.push({ id, week: s.week });
  return fresh;
}

/** The trophies on the shelf: every graded win, newest first. */
export interface Trophy {
  raceName: string;
  raceClass: 'g1' | 'g2' | 'g3';
  horseName: string;
  week: number;
  code: string | null;
}
export function trophies(s: CareerState): Trophy[] {
  return s.history
    .filter((h) => h.place === 1 && (h.raceClass === 'g1' || h.raceClass === 'g2' || h.raceClass === 'g3'))
    .map((h) => ({ raceName: h.raceName, raceClass: h.raceClass as 'g1' | 'g2' | 'g3', horseName: h.horseName, week: h.week, code: g1CodeOf(h.raceName) }))
    .reverse();
}

/** What a graded win brings: owner's and trainer's trust. */
export const GRADED_WIN_TRUST: Record<'g1' | 'g2' | 'g3', number> = { g3: 3, g2: 5, g1: 8 };
