import { describe, expect, it } from 'vitest';
import { RandomGenerator } from '../../core/RandomGenerator';
import { newCareer } from '../helpers/career';
import { introduceTrainers, introductionChance } from '../../career/Introductions';
import { CareerManager } from '../../career/CareerManager';
import { HOME_BOOKING } from '../../career/RaceEntryManager';
import { trainerTrustDelta } from '../../career/TrainerRelations';
import { TRAINER_PROFILES } from '../../career/CareerWorld';
import { careerCtx } from '../helpers/career';
import { centerFit, venueOnDate } from '../../career/RaceEntryManager';
import { bestLeadingRank, standings } from '../../career/Leading';
import { GOALS } from '../../career/Goals';
import { regularMounts } from '../../career/Mounts';
import { reputation } from '../../career/CareerProgression';
import { jockeyAge, staffTurnover, trainerAge, weeklyStaffRetirements } from '../../career/Retirements';
import { isSuspended } from '../../career/RideOfferManager';
import { AI_JOCKEYS, ROOKIE } from '../helpers/fixtures';
import { WEEKS_PER_YEAR } from '../../career/CareerTypes';

describe('所属厩舎でデビュー、知り合う調教師 (Phase 10-G)', () => {
  it('debuts with only the home stable known, and has a ride for it in the first week, whichever master is chosen', () => {
    for (const t of TRAINER_PROFILES) {
      for (const seed of ['a', 'b', 'c', 'd', 'e']) {
        const cm = CareerManager.newCareer({ seed, homeTrainerId: t.id, player: { name: 'x', skills: ROOKIE.skills }, aiJockeys: AI_JOCKEYS }, careerCtx(seed));
        expect(cm.state.homeTrainerId).toBe(t.id);
        expect(cm.state.trainers.find((x) => x.id === t.id)!.style).toBe(t.style);
        expect(cm.state.knownTrainers).toEqual([t.id]);
        expect(cm.state.offers.length).toBeGreaterThan(0);
        for (const o of cm.state.offers) expect(cm.horse(o.horseId).trainerId).toBe(t.id);
      }
    }
  });

  it('a mentor books the apprentice more than a closed stable, which also builds trust more slowly', () => {
    expect(HOME_BOOKING.mentor).toBeGreaterThan(HOME_BOOKING.winner);
    expect(HOME_BOOKING.winner).toBeGreaterThan(HOME_BOOKING.closed);
    const t = (style: 'mentor' | 'winner' | 'closed') => ({ id: 'x', name: 'x', strictness: 0.5, style });
    const gain = (style: 'mentor' | 'winner' | 'closed') => trainerTrustDelta(t(style), 1, 5, 14, 70, true);
    expect(gain('mentor')).toBeGreaterThan(gain('winner'));
    expect(gain('winner')).toBeGreaterThan(gain('closed'));
  });

  it('only known stables book the player, and more stables arrive as the player wins', () => {
    const cm = newCareer('grow');
    let known = 1;
    for (let w = 0; w < 2 * WEEKS_PER_YEAR; w++) {
      for (const o of cm.state.offers) {
        const t = cm.horse(o.horseId).trainerId;
        expect(cm.state.knownTrainers).toContain(t);
        cm.respond(o.raceId, true);
      }
      for (const p of cm.pendingRides()) cm.quickPlayerRace(p.race.id);
      cm.advanceWeek();
      known = Math.max(known, cm.state.knownTrainers!.length);
    }
    expect(known).toBeGreaterThan(2);
    expect(cm.state.introductions!.length).toBe(cm.state.knownTrainers!.length - 1);
  });

  it('the chance rises with wins and never exceeds the cap; an older save (no list) knows everyone', () => {
    const cm = newCareer('chance');
    const base = introductionChance(cm.state);
    cm.player.recentWins.push(1, 1, 1, 1, 1, 1, 1, 1);
    expect(introductionChance(cm.state)).toBeGreaterThan(base);
    cm.player.recentWins.push(...Array(500).fill(1));
    expect(introductionChance(cm.state)).toBeLessThanOrEqual(0.2);
    delete cm.state.knownTrainers;
    expect(introduceTrainers(cm.state)).toEqual([]);
  });
});

describe('NPC騎手の名前と師匠100人', () => {
  it('there are 100 stables, each with a unique name and a personality, covering all three', () => {
    expect(TRAINER_PROFILES).toHaveLength(100);
    expect(new Set(TRAINER_PROFILES.map((t) => t.name)).size).toBe(100);
    expect(new Set(TRAINER_PROFILES.map((t) => t.style))).toEqual(new Set(['mentor', 'winner', 'closed']));
    expect(newCareer('n').state.trainers).toHaveLength(100);
  });
  it('the AI jockeys have full, distinct names with no placeholder text', () => {
    const names = AI_JOCKEYS.map((j) => j.name);
    expect(new Set(names).size).toBe(names.length);
    for (const n of names) expect(n).toMatch(/^\S+ \S+$/);
    for (const n of names) expect(n).not.toMatch(/サンプル|AI/);
  });
});

describe('美浦・栗東とお手馬', () => {
  it('stables and jockeys are split between 美浦 and 栗東, each personality has both, and the player is based with the master', () => {
    const count = (c: string) => TRAINER_PROFILES.filter((t) => t.center === c).length;
    expect(count('miho')).toBeGreaterThanOrEqual(40);
    expect(count('ritto')).toBeGreaterThanOrEqual(40);
    for (const style of ['mentor', 'winner', 'closed']) expect(new Set(TRAINER_PROFILES.filter((t) => t.style === style).map((t) => t.center)).size).toBe(2);
    const cm = CareerManager.newCareer({ seed: 'c', homeTrainerId: 'tr-2', player: { name: 'x', skills: ROOKIE.skills }, aiJockeys: AI_JOCKEYS }, careerCtx('c'));
    expect(cm.player.center).toBe(TRAINER_PROFILES[1]!.center);
    const ai = cm.state.jockeys.filter((j) => !j.isPlayer);
    expect(ai.filter((j) => j.center === 'miho').length).toBe(80);
    expect(ai.filter((j) => j.center === 'ritto').length).toBe(80);
  });

  it('a stable fits the courses near its own centre and not the far ones', () => {
    const s = newCareer('fit').state;
    const miho = s.trainers.find((t) => t.center === 'miho')!;
    expect(centerFit(s, miho.id, 'tokyo')).toBe(4);
    expect(centerFit(s, miho.id, 'hanshin')).toBe(-4);
    expect(centerFit(s, miho.id, 'sapporo')).toBe(0);
  });

  it('お手馬 are the 主戦 horses and those ridden twice or more, with the record together', () => {
    const cm = newCareer('mounts');
    const s = cm.state;
    expect(regularMounts(s)).toEqual([]);
    const h = s.horses.find((x) => !x.retired)!;
    const ride = (place: number, week: number) => s.history.push({ week, raceId: `r${week}`, raceName: 'テスト', raceClass: 'c1', horseId: h.data.id, horseName: h.data.name, place, fieldSize: 14, evaluation: null, trainerTrustDelta: 0, ownerTrustDelta: 0, instructionFollowed: null, auto: false });
    ride(3, 1);
    expect(regularMounts(s)).toEqual([]); // once is not enough
    ride(1, 2);
    const m = regularMounts(s);
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ horseId: h.data.id, rides: 2, wins: 1, places: 2, best: 1, main: false });
    h.mainJockeyId = s.playerId;
    expect(regularMounts(s)[0]!.main).toBe(true);
    const other = s.horses.find((x) => x !== h && !x.retired)!;
    other.mainJockeyId = s.playerId;
    expect(regularMounts(s).map((x) => x.horseId)).toContain(other.data.id);
  });
});

describe('リーディング (Phase 10-G)', () => {
  it('counts the season per jockey, ranks by wins then earnings, and closes each season into the history', () => {
    const cm = newCareer('lead');
    for (let w = 0; w < 2 * WEEKS_PER_YEAR + 3; w++) {
      for (const o of cm.state.offers) cm.respond(o.raceId, true);
      for (const p of cm.pendingRides()) cm.quickPlayerRace(p.race.id);
      cm.advanceWeek();
      if (w === 20) {
        const rows = standings(cm.state);
        expect(rows).toHaveLength(cm.state.jockeys.length);
        expect(rows.map((r) => r.rank)).toEqual(rows.map((_, i) => i + 1));
        for (let i = 1; i < rows.length; i++) expect(rows[i - 1]!.wins).toBeGreaterThanOrEqual(rows[i]!.wins);
        expect(rows.reduce((a, r) => a + r.wins, 0)).toBeGreaterThan(0);
      }
    }
    const hist = cm.state.leadingHistory!;
    expect(hist.map((h) => h.season)).toEqual([0, 1]);
    for (const h of hist) {
      expect(h.wins).toBeGreaterThan(0);
      expect(h.playerRank).toBeGreaterThanOrEqual(1);
      expect(h.playerRank).toBeLessThanOrEqual(cm.state.jockeys.length);
    }
    // the new season started afresh
    expect(cm.state.leading!.season).toBe(2);
    expect(bestLeadingRank(cm.state)).toBe(Math.min(...hist.map((h) => h.playerRank)));
  });

  it('the leading goals follow the best finish, and an older save with no ranking still works', () => {
    const s = newCareer('lead2').state;
    delete s.leading;
    expect(standings(s)).toHaveLength(s.jockeys.length);
    expect(GOALS.find((g) => g.id === 'leading-10')!.progress(s).cur).toBe(0);
    s.leadingHistory = [{ season: 0, jockeyId: 'x', name: 'x', wins: 90, playerRank: 7, playerWins: 20 }];
    expect(GOALS.find((g) => g.id === 'leading-10')!.progress(s).cur).toBe(1);
    expect(GOALS.find((g) => g.id === 'leading-1')!.progress(s).cur).toBe(0);
    s.leadingHistory.push({ season: 1, jockeyId: 'player', name: 'p', wins: 90, playerRank: 1, playerWins: 90 });
    expect(GOALS.find((g) => g.id === 'leading-1')!.progress(s).cur).toBe(1);
  });
});

describe('騎乗停止 (Phase 10-G)', () => {
  it('a suspended jockey is not booked until the suspension ends, the player included, and then rides again', () => {
    const cm = newCareer('susp');
    const me = cm.state.playerId;
    // the first week's offers exist; suspend the player for the next three weeks
    cm.state.suspensions = { [me]: cm.state.week + 1 + 3 };
    const ai = cm.state.jockeys.find((j) => !j.isPlayer)!;
    cm.state.suspensions[ai.id] = cm.state.week + 1 + 3;
    const seen: number[] = [];
    for (let w = 0; w < 6; w++) {
      for (const o of cm.state.offers) cm.respond(o.raceId, true);
      for (const p of cm.pendingRides()) cm.quickPlayerRace(p.race.id);
      cm.advanceWeek();
      seen.push(cm.state.offers.length);
      const booked = cm.state.races.flatMap((r) => r.jockeyIds);
      if (cm.state.week <= 3) {
        expect(booked).not.toContain(me);
        expect(booked).not.toContain(ai.id);
      }
    }
    expect(seen.slice(0, 3)).toEqual([0, 0, 0]);
    expect(seen.slice(3).some((n) => n > 0)).toBe(true);
  });
});

describe('重賞の日は栗東の騎手も関東で乗る (Phase 10-G)', () => {
  it('on an ordinary day jockeys favour their own centre; where a graded race is run both centres come, the better jockeys above all', () => {
    const s = newCareer('travel').state;
    const ai = s.jockeys.filter((j) => !j.isPlayer);
    const ritto = ai.filter((j) => j.center === 'ritto');
    const count = (day: { venues: string[]; graded: string[] }, date: string) => ritto.filter((j) => venueOnDate(s, j, date, day) === 'tokyo').length;
    let plain = 0;
    let big = 0;
    for (let k = 0; k < 20; k++) {
      plain += count({ venues: ['hanshin', 'tokyo'], graded: [] }, `d${k}`);
      big += count({ venues: ['hanshin', 'tokyo'], graded: ['tokyo'] }, `d${k}`);
    }
    expect(plain / (20 * ritto.length)).toBeLessThan(0.4); // 栗東 jockeys mostly stay west on an ordinary day
    expect(big / (20 * ritto.length)).toBeGreaterThan(0.55); // a Tokyo graded race draws them east
    // and it is the better jockeys that travel
    const reps = (js: typeof ritto) => js.reduce((a, j) => a + reputation(j, s.week), 0) / Math.max(1, js.length);
    const travelled = ritto.filter((j) => venueOnDate(s, j, 'dx', { venues: ['hanshin', 'tokyo'], graded: ['tokyo'] }) === 'tokyo');
    const stayed = ritto.filter((j) => !travelled.includes(j));
    expect(reps(travelled)).toBeGreaterThanOrEqual(reps(stayed));
  });
});

describe('冠名 (Phase 10-G)', () => {
  it('name owners carry a crest, most of their horses wear it, no name is longer than 9 characters or repeated', () => {
    const s = newCareer('crest').state;
    const crested = s.owners.filter((o) => o.crest);
    expect(crested.length).toBe(7); // the top seven owners
    for (const o of crested) expect(o.policy).toBe('bigName');
    for (const o of s.owners.filter((x) => !x.crest)) expect(o.policy).not.toBe('bigName');
    let mine = 0;
    let wearing = 0;
    for (const h of s.horses) {
      const o = s.owners.find((x) => x.id === h.ownerId)!;
      expect(h.data.name.length).toBeLessThanOrEqual(9);
      if (o.crest) {
        mine++;
        if (h.data.name.startsWith(o.crest)) wearing++;
      } else {
        for (const c of crested) expect(h.data.name.startsWith(c.crest!)).toBe(false);
      }
    }
    expect(mine / s.horses.length).toBeGreaterThan(0.3); // the top seven own a good share of all horses
    expect(mine).toBeGreaterThan(10);
    expect(wearing / mine).toBeGreaterThan(0.7);
    expect(new Set(s.horses.map((h) => h.data.name)).size).toBe(s.horses.length);
  });
});

describe('騎手60歳・調教師70歳の引退と、新しい騎手・調教師 (Phase 10-G)', () => {
  it('nobody is older than the retiring age, many jockeys retire much earlier, and the retired do not ride', () => {
    const cm = newCareer('staff');
    const s = cm.state;
    const rng = new RandomGenerator('staff-test');
    const ageAtRetire: number[] = [];
    for (let w = 0; w < 52 * 12; w++) {
      s.week++;
      weeklyStaffRetirements(s, rng);
      staffTurnover(s, rng);
      for (const j of s.jockeys) if (!j.retired && !j.isPlayer) expect(jockeyAge(j, s.week), j.name).toBeLessThan(60 + 1 / 52);
      for (const t of s.trainers) if (!t.retired) expect(trainerAge(t, s.week), t.name).toBeLessThan(70 + 1 / 52);
    }
    for (const j of s.jockeys) if (j.retired) ageAtRetire.push(jockeyAge(j, j.retiredWeek!));
    expect(ageAtRetire.length).toBeGreaterThan(40);
    // most go before sixty: the forced age is the exception
    expect(ageAtRetire.filter((a) => a < 59).length / ageAtRetire.length).toBeGreaterThan(0.7);
    for (const t of s.trainers) if (t.retired) expect(trainerAge(t, t.retiredWeek!)).toBeLessThanOrEqual(70.1);
    // a retired jockey is never available, and not in the standings
    const gone = s.jockeys.find((j) => j.retired)!;
    expect(isSuspended(s, gone.id)).toBe(true);
    expect(standings(s).some((r) => r.jockeyId === gone.id)).toBe(false);
  });

  it('new jockeys (18 to 20) and trainers come every March, as many as left, so the numbers hold; a retired trainer\'s horses move to other stables', () => {
    const cm = newCareer('turnover');
    const s = cm.state;
    const rng = new RandomGenerator('turnover-test');
    const activeJ = () => s.jockeys.filter((j) => !j.retired).length;
    const activeT = () => s.trainers.filter((t) => !t.retired).length;
    const j0 = activeJ();
    const t0 = activeT();
    for (let w = 0; w < 52 * 8; w++) {
      s.week++;
      weeklyStaffRetirements(s, rng);
      staffTurnover(s, rng);
    }
    const debutsJ = (s.staffLog ?? []).filter((e) => e.kind === 'jockey-debut');
    const debutsT = (s.staffLog ?? []).filter((e) => e.kind === 'trainer-debut');
    expect(debutsJ.length).toBeGreaterThan(0);
    expect(debutsT.length).toBeGreaterThan(0);
    for (const e of debutsJ) expect(e.age).toBeGreaterThanOrEqual(18);
    for (const e of debutsJ) expect(e.age).toBeLessThanOrEqual(20);
    expect(activeJ()).toBeGreaterThan(j0 * 0.6);
    expect(activeT()).toBeGreaterThan(t0 * 0.5);
    const retiredIds = new Set(s.trainers.filter((t) => t.retired).map((t) => t.id));
    expect(retiredIds.size).toBeGreaterThan(0);
    expect(s.horses.filter((h) => retiredIds.has(h.trainerId)).length).toBe(0);
    expect(s.trainers.find((t) => t.id === s.homeTrainerId)!.retired).not.toBe(true);
    // the names stay unique
    expect(new Set(s.jockeys.map((j) => j.name)).size).toBe(s.jockeys.length);
    expect(new Set(s.trainers.map((t) => t.name)).size).toBe(s.trainers.length);
  });
});

describe('事故 in the career (Phase 10-G)', () => {
  it('a hurt jockey cannot be booked until he is well; a lost horse (予後不良) is retired for good and is not a 主戦 any more', () => {
    const cm = newCareer('accident');
    const s = cm.state;
    const race = s.races[0]!;
    const hid = race.horseIds[0]!;
    const jid = race.jockeyIds[0]!;
    const h = cm.horse(hid);
    h.mainJockeyId = jid;
    (cm as unknown as { recordAccidents: (r: typeof race, a: { index: number; fatal: boolean; injuryWeeks: number }[]) => void }).recordAccidents(race, [{ index: 0, fatal: true, injuryWeeks: 6 }]);
    expect(h.retired).toBe(true);
    expect(h.fatal).toBe(true);
    expect(h.mainJockeyId).toBeNull();
    expect(isSuspended(s, jid)).toBe(true);
    expect(isSuspended(s, jid, s.week + 6)).toBe(true);
    expect(isSuspended(s, jid, s.week + 7)).toBe(false);
    expect(s.accidentLog!.at(-1)).toMatchObject({ horseName: h.data.name, fatal: true, injuryWeeks: 6 });
  });
});

describe('治るまでスキップ (Phase 10-G)', () => {
  it('skips the weeks of an injury (or a suspension) in one go, then the player may ride again', () => {
    const cm = newCareer('skip');
    const s = cm.state;
    // hurt in a fall: out for six weeks from the next week on
    s.injured = { [s.playerId]: s.week + 1 + 6 };
    // the week in hand has been ridden (nothing accepted is left to ride)
    for (const o of s.offers) cm.respond(o.raceId, false);
    expect(cm.weeksOut()).toBe(7);
    const w0 = s.week;
    const n = cm.skipUntilRecovered();
    expect(n).toBe(7);
    expect(s.week).toBe(w0 + 7);
    expect(cm.weeksOut()).toBe(0);
    expect(isSuspended(s, s.playerId)).toBe(false);
    // a suspension counts the same, and the longer of the two decides
    s.suspensions = { [s.playerId]: s.week + 3 };
    s.injured = { [s.playerId]: s.week + 5 };
    for (const o of s.offers) cm.respond(o.raceId, false);
    expect(cm.weeksOut()).toBe(5);
    expect(cm.skipUntilRecovered()).toBe(5);
    expect(cm.weeksOut()).toBe(0);
  });

  it('does not skip while a ride that was accepted is still to be run', () => {
    const cm = newCareer('skip2');
    const s = cm.state;
    const o = s.offers[0]!;
    cm.respond(o.raceId, true);
    s.injured = { [s.playerId]: s.week + 4 };
    expect(cm.pendingRides().length).toBeGreaterThan(0);
    expect(cm.skipUntilRecovered()).toBe(0);
  });
});
