import { describe, expect, it } from 'vitest';
import { newCareer } from '../helpers/career';
import { introduceTrainers, introductionChance } from '../../career/Introductions';
import { CareerManager } from '../../career/CareerManager';
import { HOME_BOOKING } from '../../career/RaceEntryManager';
import { trainerTrustDelta } from '../../career/TrainerRelations';
import { TRAINER_PROFILES } from '../../career/CareerWorld';
import { careerCtx } from '../helpers/career';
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

describe('NPC騎手の名前と師匠25人', () => {
  it('there are 25 stables, each with a unique name and a personality, covering all three', () => {
    expect(TRAINER_PROFILES).toHaveLength(25);
    expect(new Set(TRAINER_PROFILES.map((t) => t.name)).size).toBe(25);
    expect(new Set(TRAINER_PROFILES.map((t) => t.style))).toEqual(new Set(['mentor', 'winner', 'closed']));
    expect(newCareer('n').state.trainers).toHaveLength(25);
  });
  it('the AI jockeys have full, distinct names with no placeholder text', () => {
    const names = AI_JOCKEYS.map((j) => j.name);
    expect(new Set(names).size).toBe(names.length);
    for (const n of names) expect(n).toMatch(/^\S+ \S+$/);
    for (const n of names) expect(n).not.toMatch(/サンプル|AI/);
  });
});
