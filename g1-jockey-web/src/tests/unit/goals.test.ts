import { describe, expect, it } from 'vitest';
import { GOALS, RANKS, activeGoals, checkGoals, g1Won, rankIndex, trophies } from '../../career/Goals';
import type { CareerState, RideHistoryEntry } from '../../career/CareerTypes';
import { newCareer } from '../helpers/career';

const win = (name: string, cls: RideHistoryEntry['raceClass'], distance = 2000): RideHistoryEntry => ({
  week: 3, raceId: name, raceName: name, raceClass: cls, horseId: 'h', horseName: 'テスト', place: 1, fieldSize: 16, evaluation: null,
  trainerTrustDelta: 0, ownerTrustDelta: 0, instructionFollowed: null, auto: false, distance,
});
const rec = (s: CareerState, o: Partial<CareerState['jockeys'][number]['record']>) => Object.assign(s.jockeys.find((j) => j.id === s.playerId)!.record, o);

describe('ランクと目標 (Phase 10-G)', () => {
  it('ranks rise with wins, graded wins and GI wins, and never skip backwards', () => {
    const r = { rides: 0, wins: 0, places: 0, gradedWins: 0, g1Wins: 0, earnings: 0 };
    expect(RANKS[rankIndex(r)]!.label).toBe('見習い');
    expect(RANKS[rankIndex({ ...r, wins: 10 })]!.label).toBe('中堅');
    expect(RANKS[rankIndex({ ...r, wins: 12, gradedWins: 1 })]!.label).toBe('重賞ジョッキー');
    expect(RANKS[rankIndex({ ...r, wins: 12, gradedWins: 1, g1Wins: 1 })]!.label).toBe('一流');
    expect(RANKS[rankIndex({ ...r, g1Wins: 10 })]!.label).toBe('トップジョッキー');
  });

  it('a new career has the three easiest goals active and none reached', () => {
    const s = newCareer('goal').state;
    expect(activeGoals(s).map((g) => g.tier)).toEqual([1, 1, 1]);
    expect(checkGoals(s)).toEqual([]);
  });

  it('the 三冠 goals track the named races, and a goal is reached once', () => {
    const s = newCareer('goal2').state;
    s.history.push(win('皐月賞', 'g1'), win('東京優駿(日本ダービー)', 'g1'));
    expect(g1Won(s)).toEqual(new Set(['satsuki', 'derby']));
    const crown = GOALS.find((g) => g.id === 'triple-crown')!;
    expect(crown.progress(s)).toEqual({ cur: 2, target: 3 });
    s.history.push(win('菊花賞', 'g1'));
    rec(s, { g1Wins: 3, gradedWins: 3, wins: 5 });
    const fresh = checkGoals(s);
    expect(fresh).toContain('triple-crown');
    expect(fresh).toContain('g1-3');
    expect(checkGoals(s)).toEqual([]);
  });

  it('short-distance graded wins count by distance, and the shelf lists graded wins newest first', () => {
    const s = newCareer('goal3').state;
    for (let i = 0; i < 5; i++) s.history.push(win(`短距離重賞${i}`, 'g3', 1200));
    s.history.push(win('有馬記念', 'g1'));
    expect(GOALS.find((g) => g.id === 'sprint-5')!.progress(s)).toEqual({ cur: 5, target: 5 });
    const t = trophies(s);
    expect(t).toHaveLength(6);
    expect(t[0]!.raceName).toBe('有馬記念');
    expect(t[0]!.code).toBe('arima');
  });
});
