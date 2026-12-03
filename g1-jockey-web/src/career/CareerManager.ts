import { GameEngine } from '../core/GameEngine';
import { RandomGenerator } from '../core/RandomGenerator';
import { DataRepository } from '../data/DataRepository';
import { raceFatigue, weeklyRecovery } from '../horse/HorseCondition';
import { gainExperience } from '../jockey/JockeyExperience';
import { evaluateRide, potentialTime, type RidingEvaluationResult } from '../jockey/RidingEvaluation';
import type { CourseData } from '../racing/RaceCourse';
import type { RaceResult, RunnerResult } from '../racing/RaceResult';
import { RaceRecorder, buildRace, type RaceSpec } from '../simulation/RaceReplay';
import { checkAchievements } from './AchievementManager';
import { introduceTrainers } from './Introductions';
import { rollOutcome } from '../racing/Accidents';
import { staffTurnover, weeklyStaffRetirements } from './Retirements';
import { applyPlan, evaluateSuggestion, settlePlan, weeksSinceAsked, type SuggestionResult } from './Suggestions';
import { closeSeason, recordSeason } from './Leading';
import { GRADED_WIN_TRUST, RANKS, checkGoals, rankIndex, trophies, type Trophy } from './Goals';
import type { RaceCalendar } from './ProgramCalendar';
import { apprenticeAllowance, asJockeyData, horseDataAt, horseRating, promote, pruneRetired, debutHorses, reputation, weeklyRetirements, yearEnd } from './CareerProgression';
import { WEEKS_PER_YEAR, isGraded, type SuggestionKind, type CareerRace, type CareerState, type Instruction, PRIZE } from './CareerTypes';
import { createCareer, type NewCareerOptions } from './CareerWorld';
import { considerMainJockey, ownerTrustDelta } from './OwnerRelations';
import { quickRace, type QuickPlacing } from './QuickRaceModel';
import { buildCareerRace, clearRepCache, dayVenuesOf, type DayVenues, ensureDebutRide, rebookWithoutPlayer, venueOnDate, type WeekBuild } from './RaceEntryManager';
import { runAbstractVenues } from './AbstractDay';
import { offersFor } from './RideOfferManager';
import { updateRivalry } from './RivalManager';
import { followedInstruction, trainerTrustDelta } from './TrainerRelations';

export interface CareerContext {
  calendar: RaceCalendar;
  courses: CourseData[];
}

export interface PlayerRide {
  race: CareerRace;
  horseId: string;
  horseName: string;
  instruction: Instruction;
}

/** What changed for the player after a ride (shown on the result screen). */
export interface RideOutcome {
  place: number;
  fieldSize: number;
  trainerTrustDelta: number;
  ownerTrustDelta: number;
  instructionFollowed: boolean | null;
  becameMainJockey: boolean;
  lostMainJockey: boolean;
  newAchievements: string[];
  /** 重賞勝利: the trophy won, and the trust it brought. */
  trophy: Trophy | null;
  gradedBonus: number;
  /** Rank before and after, when it went up. */
  rankUp: { from: string; to: string } | null;
  goalsDone: string[];
  /** 落馬 in this ride: the player's horse came down, was lost (予後不良) and/or the player was hurt (weeks out). */
  fell: boolean;
  fatal: boolean;
  injuryWeeks: number;
  /** 失格 in this ride (the player's horse excluded) and the 騎乗停止 that followed, in weeks. */
  disqualified: boolean;
  suspensionWeeks: number;
  skillsBefore: CareerState['jockeys'][number]['skills'];
  skillsAfter: CareerState['jockeys'][number]['skills'];
}

const SHARE = [1, 0.4, 0.25, 0.15, 0.1];
/** The most horses the player can be 主戦騎手 of. */
export const MAX_MAIN_HORSES = 12;
/** Chance that a race run with the fast model has a fall (about one in forty, as in the real racing). */
const QUICK_FALL_CHANCE = 0.025;
/** … and in a steeplechase (about one race in fifteen). */
const QUICK_FALL_CHANCE_JUMP = 0.065;
/** A full programme gives about three and a half times the rides of the old three races a week; each teaches less so a season's growth is the same. */
const FULL_DAY_XP_SCALE = 0.3;

/** Career loop (spec §12): weekly offers → rides → results → relations / growth → next week. */
import { silksSchema, type JockeySilks } from '../jockey/Silks';

export class CareerManager {
  constructor(
    public state: CareerState,
    readonly ctx: CareerContext,
  ) {
    if (state.races.length === 0 && state.done.length === 0) this.prepareWeek();
  }

  static newCareer(o: NewCareerOptions, ctx: CareerContext): CareerManager {
    return new CareerManager(createCareer(o), ctx);
  }

  get player() {
    return this.state.jockeys.find((j) => j.id === this.state.playerId)!;
  }

  /** 勝負服 of the player (validated; stored in the save, shown on the 3D jockey). */
  setPlayerSilks(silks: JockeySilks): void {
    this.player.silks = silksSchema.parse(silks);
  }

  /** The courses of each date this week (worked out from the races, so it also holds for a week loaded from a save). */
  private get dayVenues(): DayVenues {
    return dayVenuesOf(this.state.races.map((r) => ({ date: r.date, venueId: r.venueId, raceClass: r.raceClass })));
  }

  /** 同じ日は同じ競馬場: if the player is booked at two courses on one date, only the course of the better race keeps the player. */
  private oneCoursePerDay(): void {
    const s = this.state;
    const rank: Record<string, number> = { g1: 6, g2: 5, g3: 4, open: 3, c3: 2, c2: 1, c1: 0, maiden: 0 };
    const byDate = new Map<string, CareerRace[]>();
    for (const r of s.races) if (r.date && r.venueId && r.jockeyIds.includes(s.playerId)) byDate.set(r.date, [...(byDate.get(r.date) ?? []), r]);
    for (const list of byDate.values()) {
      const venues = new Set(list.map((r) => r.venueId));
      if (venues.size <= 1) continue;
      const keep = [...list].sort((a, b) => (rank[b.raceClass] ?? 0) - (rank[a.raceClass] ?? 0))[0]!.venueId;
      for (const r of list) {
        if (r.venueId === keep) continue;
        for (let i = 0; i < r.jockeyIds.length; i++) if (r.jockeyIds[i] === s.playerId) rebookWithoutPlayer(s, r, r.horseIds[i]!, this.dayVenues);
      }
    }
  }

  /** Where the player rides on each date of the week: the choice made, else the default for the player (see venueOnDate). */
  playerVenues(): Record<string, string> {
    const cal = this.ctx.calendar;
    const program = cal.weekProgram?.(this.state.week) ?? [];
    const info = dayVenuesOf(program.map((g) => ({ date: g.date, venueId: g.venueId, raceClass: g.raceClass })));
    const out: Record<string, string> = {};
    for (const [date, d] of info) {
      const chosen = this.state.venueChoice?.[date];
      out[date] = chosen && d.venues.includes(chosen) ? chosen : venueOnDate(this.state, this.player, date, d);
    }
    return out;
  }

  /** Choose the course to ride at on a date. Only before any ride of the week; the week's offers are made again for that course. */
  chooseVenue(date: string, venueId: string): void {
    if (this.state.done.length > 0) throw new Error('CareerManager: the course cannot be changed once a ride of the week has been run');
    const program = this.ctx.calendar.weekProgram?.(this.state.week) ?? [];
    if (!program.some((g) => g.date === date && g.venueId === venueId)) throw new Error('CareerManager: no such course on that date');
    this.state.venueChoice = { ...(this.state.venueChoice ?? {}), [date]: venueId };
    this.prepareWeek();
  }

  /** Builds this week's races, bookings and the player's offers. */
  prepareWeek(): void {
    const cal = this.ctx.calendar;
    if (cal.weekProgram && cal.slotsAt && cal.weekProgram(this.state.week).length > 0) {
      // the real programme: the player is at one course each day and the whole day's races (1R–12R) are run there
      const venues = this.playerVenues();
      const slots = cal.slotsAt(this.state.week, venues);
      const info = dayVenuesOf(cal.weekProgram(this.state.week).map((g) => ({ date: g.date, venueId: g.venueId, raceClass: g.raceClass })));
      const build: WeekBuild = { taken: new Set(), rides: new Map() };
      const rank: Record<string, number> = { g1: 6, g2: 5, g3: 4, open: 3, c3: 2, c2: 1, c1: 0, maiden: 0 };
      // the big races choose their field and jockeys first; the races keep their order of the day
      const order = slots.map((s, i) => i).sort((a, b) => (rank[slots[b]!.raceClass] ?? 0) - (rank[slots[a]!.raceClass] ?? 0) || a - b);
      const built = new Map<number, CareerRace>();
      for (const i of order) {
        const r = buildCareerRace(this.state, slots[i]!, i, info, build);
        if (r) built.set(i, r);
      }
      this.state.races = slots.map((_, i) => built.get(i)).filter((r): r is CareerRace => r !== undefined);
    } else {
      const slots = cal.racesForWeek(this.state.week);
      const dv = dayVenuesOf(slots);
      this.state.races = slots.map((s, i) => buildCareerRace(this.state, s, i, dv)).filter((r): r is CareerRace => r !== null);
    }
    this.oneCoursePerDay();
    ensureDebutRide(this.state);
    this.state.offers = offersFor(this.state, this.state.races);
    this.state.done = [];
  }

  race(id: string): CareerRace {
    const r = this.state.races.find((x) => x.id === id);
    if (!r) throw new Error(`CareerManager: unknown race ${id}`);
    return r;
  }

  /**
   * 進言: as a horse's 主戦騎手 the player asks its connections for something; they may say no (see Suggestions.ts).
   * Returns the answer with the reasons. An accepted request changes the horse's plan; asking again too soon costs a little trust.
   */
  suggest(horseId: string, kind: SuggestionKind): SuggestionResult {
    const s = this.state;
    const h = this.horse(horseId);
    if (h.mainJockeyId !== s.playerId || h.retired) throw new Error('CareerManager: only the 主戦騎手 of a horse can make a suggestion');
    const since = weeksSinceAsked(s, horseId);
    const r = evaluateSuggestion(s, h, kind);
    if (r.accepted) applyPlan(s, h, kind);
    if (since < 1) {
      // asking again in the same week annoys the trainer
      s.trust.trainers[h.trainerId] = clamp((s.trust.trainers[h.trainerId] ?? 30) - 1);
    } else if (r.accepted) {
      s.trust.trainers[h.trainerId] = clamp((s.trust.trainers[h.trainerId] ?? 30) + 0.5);
    }
    s.suggestions = [...(s.suggestions ?? []), { week: s.week, horseId, kind, accepted: r.accepted }].slice(-40);
    return r;
  }

  respond(raceId: string, accept: boolean): void {
    const o = this.state.offers.find((x) => x.raceId === raceId);
    if (!o || o.status !== 'open') return;
    o.status = accept ? 'accepted' : 'declined';
    if (!accept) rebookWithoutPlayer(this.state, this.race(raceId), o.horseId, this.dayVenues);
  }

  /** Accepted rides not yet run this week. */
  pendingRides(): PlayerRide[] {
    return this.state.offers
      .filter((o) => o.status === 'accepted' && !this.state.done.includes(o.raceId))
      .map((o) => {
        const race = this.race(o.raceId);
        const i = race.horseIds.indexOf(o.horseId);
        return { race, horseId: o.horseId, horseName: this.horse(o.horseId).data.name, instruction: race.instructions[i]! };
      });
  }

  horse(id: string) {
    const h = this.state.horses.find((x) => x.data.id === id);
    if (!h) throw new Error(`CareerManager: unknown horse ${id}`);
    return h;
  }

  /** Data repository of the world as it is this week (current abilities), for the race engine. */
  repository(): DataRepository {
    const horses = this.state.races.flatMap((r) => r.horseIds).filter((v, i, a) => a.indexOf(v) === i).map((id) => horseDataAt(this.horse(id), this.state.week));
    return DataRepository.fromRecords(horses, this.ctx.courses, this.state.jockeys.map(asJockeyData));
  }

  /** Race spec for the engine; the player's horse is player-ridden unless `auto`. */
  raceSpec(raceId: string, auto = false): RaceSpec {
    const race = this.race(raceId);
    const pi = race.jockeyIds.indexOf(this.state.playerId);
    return {
      courseId: race.courseId,
      distance: race.distance,
      going: race.going,
      seed: race.seed,
      playerIndex: auto ? -1 : pi,
      ...(race.jump ? { jump: true } : {}),
      entries: race.horseIds.map((hid, i) => {
        const j = this.state.jockeys.find((x) => x.id === race.jockeyIds[i])!;
        return { horseId: hid, jockeyId: j.id, day: { condition: this.horse(hid).condition, motivation: 0.5, weightDelta: -apprenticeAllowance(j) } };
      }),
    };
  }

  /** おまかせ騎乗: the race is run in full, the player's horse ridden by an AI with the player's skills. */
  autoRide(raceId: string): { result: RaceResult; evaluation: RidingEvaluationResult; outcome: RideOutcome } {
    const race = this.race(raceId);
    const repo = this.repository();
    const rm = buildRace(this.raceSpec(raceId, true), repo);
    const rec = new RaceRecorder(rm);
    const engine = new GameEngine();
    engine.addSystem(rm);
    engine.addSystem(rec);
    while (!rm.isFinished && engine.tick < 60 * 400) engine.runTicks(60);
    const result = rm.result();
    const pi = race.jockeyIds.indexOf(this.state.playerId);
    const evaluation = this.evaluate(raceId, result, rec.samples[pi]!);
    const outcome = this.applyPlayerRace(raceId, result, evaluation, true);
    return { result, evaluation, outcome };
  }

  evaluate(raceId: string, result: RaceResult, samples: RaceRecorder['samples'][number], assisted = false): RidingEvaluationResult {
    const race = this.race(raceId);
    const pi = race.jockeyIds.indexOf(this.state.playerId);
    const runner = result.runners.find((x) => x.index === pi)!;
    const horse = horseDataAt(this.horse(race.horseIds[pi]!), this.state.week);
    const course = this.ctx.courses.find((c) => c.id === race.courseId)!;
    const pot = potentialTime(horse, { condition: this.horse(race.horseIds[pi]!).condition, motivation: 0.5, weightDelta: -apprenticeAllowance(this.player) }, course, race.distance, race.going);
    return evaluateRide(runner, samples, race.distance, pot, assisted);
  }

  /** The accidents of the race being recorded (for the outcome of the player's ride). */
  private lastAccidents: { index: number; fatal: boolean; injuryWeeks: number }[] = [];

  /** 落馬・競走中止・予後不良・負傷: a lost horse is retired for good, a hurt jockey cannot ride for the weeks. */
  private recordAccidents(race: CareerRace, acc: { index: number; fatal: boolean; injuryWeeks: number }[]): void {
    const s = this.state;
    this.lastAccidents = acc;
    for (const a of acc) {
      const hid = race.horseIds[a.index]!;
      const jid = race.jockeyIds[a.index]!;
      const h = this.horse(hid);
      const j = s.jockeys.find((x) => x.id === jid)!;
      if (a.fatal) {
        h.retired = true;
        h.fatal = true;
        h.mainJockeyId = null;
      }
      if (a.injuryWeeks > 0) (s.injured ??= {})[jid] = Math.max(s.injured[jid] ?? 0, s.week + 1 + a.injuryWeeks);
      s.accidentLog = [...(s.accidentLog ?? []), { week: s.week, raceName: race.name, horseName: h.data.name, jockeyName: j.name, fatal: a.fatal, injuryWeeks: a.injuryWeeks, mine: jid === s.playerId }].slice(-60);
    }
  }

  /** A fall in a race run with the fast model (about one race in forty): one runner comes down and is placed last. */
  private quickAccident(race: CareerRace, placings: QuickPlacing[]): QuickPlacing[] {
    const rng = new RandomGenerator(`${race.seed}:accident`);
    if (!rng.chance(race.jump ? QUICK_FALL_CHANCE_JUMP : QUICK_FALL_CHANCE) || placings.length < 4) {
      this.recordAccidents(race, []);
      return placings;
    }
    const k = rng.int(0, placings.length - 1);
    const down = placings[k]!;
    const out = rollOutcome(rng.fork('outcome'));
    const rest = placings.filter((_, i) => i !== k).map((p, i) => ({ ...p, place: i + 1 }));
    this.recordAccidents(race, [{ index: race.horseIds.indexOf(down.horseId), ...out }]);
    return [...rest, { ...down, place: placings.length, time: NaN }];
  }

  /** Records a race the player rode (live or auto) and updates the career. */
  applyPlayerRace(raceId: string, result: RaceResult, evaluation: RidingEvaluationResult | null, auto: boolean): RideOutcome {
    const race = this.race(raceId);
    const placings: QuickPlacing[] = result.runners.map((x) => ({ horseId: race.horseIds[x.index]!, jockeyId: race.jockeyIds[x.index]!, place: x.place, time: x.time }));
    const pi = race.jockeyIds.indexOf(this.state.playerId);
    const runner = result.runners.find((x) => x.index === pi) ?? null;
    this.recordAccidents(race, result.accidents);
    // 失格 and 騎乗停止: the jockey of a horse disqualified after the stewards' inquiry cannot ride for a while
    for (const d of result.stewards) {
      if (d.penalty !== 'disqualified') continue;
      const jid = race.jockeyIds[d.offender];
      if (!jid) continue;
      (this.state.suspensions ??= {})[jid] = Math.max(this.state.suspensions[jid] ?? 0, this.state.week + 1 + d.suspensionWeeks);
    }
    return this.applyResult(race, placings, { runner, evaluation, auto })!;
  }

  /** Headless: resolve a player's ride with the fast model (career simulation, tests). */
  quickPlayerRace(raceId: string): RideOutcome {
    const race = this.race(raceId);
    return this.applyResult(race, this.quickAccident(race, quickRace(this.state, race)), { runner: null, evaluation: null, auto: true })!;
  }

  /** Runs every race the player is not riding in with the fast model. */
  simulateOtherRaces(): void {
    const mine = new Set(this.state.offers.filter((o) => o.status === 'accepted').map((o) => o.raceId));
    for (const r of this.state.races) {
      if (this.state.done.includes(r.id) || mine.has(r.id)) continue;
      // an offer left open counts as declined
      const open = this.state.offers.find((o) => o.raceId === r.id && o.status === 'open');
      if (open) this.respond(r.id, false);
      this.applyResult(r, this.quickAccident(r, quickRace(this.state, r)), null);
    }
    // the courses the player is not at: only the jockeys' results
    const program = this.ctx.calendar.weekProgram?.(this.state.week);
    if (program && program.length > 0) runAbstractVenues(this.state, program, this.playerVenues());
  }

  private applyResult(race: CareerRace, placings: QuickPlacing[], player: { runner: RunnerResult | null; evaluation: RidingEvaluationResult | null; auto: boolean } | null): RideOutcome | null {
    const s = this.state;
    const n = placings.length;
    const rankBefore = s.rank ?? rankIndex(this.player.record);
    // 落馬: what came of it for the player's own horse and ride (set by recordAccidents)
    const mineAcc = this.lastAccidents.find((a) => race.jockeyIds[a.index] === s.playerId);
    const fellNow = mineAcc !== undefined;
    const fatalNow = mineAcc?.fatal === true;
    const injuredNow = mineAcc?.injuryWeeks ?? 0;
    for (const p of placings) {
      const h = this.horse(p.horseId);
      const j = s.jockeys.find((x) => x.id === p.jockeyId)!;
      const prize = Math.round(PRIZE[race.raceClass] * (SHARE[p.place - 1] ?? 0));
      h.record.starts++;
      h.record.earnings += prize;
      j.record.rides++;
      j.record.earnings += Math.round(prize * 0.05);
      recordSeason(s, j.id, p.place, Math.round(prize * 0.05), race.raceClass === 'g1' || race.raceClass === 'g2' || race.raceClass === 'g3');
      if (p.place === 1) {
        h.record.wins++;
        h.horseClass = h.jumper ? 'open' : promote(h.horseClass);
        j.record.wins++;
        j.recentWins.push(s.week);
        if (isGraded(race.raceClass)) j.record.gradedWins++;
        if (race.raceClass === 'g1') j.record.g1Wins++;
      } else if (p.place <= 3) {
        h.record.places++;
        j.record.places++;
      }
      h.fatigue = Math.min(1, h.fatigue + raceFatigue(race.distance));
      settlePlan(s, h, { graded: race.raceClass === 'g1' || race.raceClass === 'g2' || race.raceClass === 'g3' });
      h.playerRides = p.jockeyId === s.playerId ? h.playerRides + 1 : 0;
    }
    updateRivalry(s, placings, race.raceClass);
    s.done.push(race.id);
    if (!player) return null;

    const mine = placings.find((p) => p.jockeyId === s.playerId)!;
    const h = this.horse(mine.horseId);
    const trainer = s.trainers.find((t) => t.id === h.trainerId)!;
    const owner = s.owners.find((o) => o.id === h.ownerId)!;
    const instr = race.instructions[race.horseIds.indexOf(mine.horseId)]!;
    const followed = followedInstruction(instr, player.runner, n);
    const evalScore = player.evaluation?.overall ?? null;
    // expected place = the horse's ability rank in this field
    const ranked = [...race.horseIds].sort((a, b) => horseRating(this.horse(b), s.week) - horseRating(this.horse(a), s.week));
    const expected = ranked.indexOf(mine.horseId) + 1;
    const dT = trainerTrustDelta(trainer, mine.place, expected, n, evalScore, followed);
    const dO = ownerTrustDelta(mine.place, expected, n, race.raceClass, evalScore);
    s.trust.trainers[trainer.id] = clamp((s.trust.trainers[trainer.id] ?? 30) + dT);
    s.trust.owners[owner.id] = clamp((s.trust.owners[owner.id] ?? 30) + dO);
    const wonGraded = mine.place === 1 && (race.raceClass === 'g1' || race.raceClass === 'g2' || race.raceClass === 'g3');
    const gradedBonus = wonGraded ? GRADED_WIN_TRUST[race.raceClass as 'g1' | 'g2' | 'g3'] : 0;
    if (gradedBonus) {
      s.trust.trainers[trainer.id] = clamp(s.trust.trainers[trainer.id]! + gradedBonus);
      s.trust.owners[owner.id] = clamp(s.trust.owners[owner.id]! + gradedBonus);
    }

    const before = { ...this.player.skills };
    this.player.skills = gainExperience(this.player.skills, race.raceClass, player.evaluation, this.ctx.calendar.slotsAt ? FULL_DAY_XP_SCALE : 1);

    const rng = new RandomGenerator(`${race.seed}:main`);
    const rivalRep = Math.max(...s.jockeys.filter((j) => !j.isPlayer).map((j) => reputation(j, s.week)));
    const decision = considerMainJockey(
      { horse: h, owner, ownerTrust: s.trust.owners[owner.id]!, trainerTrust: s.trust.trainers[trainer.id]!, playerRep: reputation(this.player, s.week), rivalRep, lastPlace: mine.place },
      rng,
    );
    // a jockey has a limited number of regular mounts (a name rider of the real racing has a dozen or so)
    const nMain = s.horses.filter((x) => x.mainJockeyId === s.playerId && !x.retired).length;
    if (decision === 'appoint' && (nMain < MAX_MAIN_HORSES || h.mainJockeyId === s.playerId)) h.mainJockeyId = s.playerId;
    if (decision === 'dismiss') h.mainJockeyId = null;

    s.history.push({
      week: s.week,
      raceId: race.id,
      raceName: race.name,
      raceClass: race.raceClass,
      horseId: h.data.id,
      horseName: h.data.name,
      place: mine.place,
      fieldSize: n,
      evaluation: evalScore,
      trainerTrustDelta: dT,
      ownerTrustDelta: dO,
      instructionFollowed: followed,
      auto: player.auto,
      distance: race.distance,
    });
    clearRepCache(s);
    const rankAfter = rankIndex(this.player.record);
    s.rank = Math.max(rankBefore, rankAfter);
    return {
      place: mine.place,
      fieldSize: n,
      trainerTrustDelta: dT,
      ownerTrustDelta: dO,
      instructionFollowed: followed,
      becameMainJockey: decision === 'appoint',
      lostMainJockey: decision === 'dismiss',
      newAchievements: checkAchievements(s),
      trophy: wonGraded ? (trophies(s)[0] ?? null) : null,
      gradedBonus,
      rankUp: rankAfter > rankBefore ? { from: RANKS[rankBefore]!.label, to: RANKS[rankAfter]!.label } : null,
      goalsDone: checkGoals(s),
      fell: player.runner?.fell === true || fellNow,
      fatal: fatalNow,
      injuryWeeks: injuredNow,
      disqualified: player.runner?.disqualified === true,
      suspensionWeeks: s.suspensions?.[s.playerId] !== undefined && s.suspensions[s.playerId]! > s.week ? s.suspensions[s.playerId]! - s.week - 1 : 0,
      skillsBefore: before,
      skillsAfter: { ...this.player.skills },
    };
  }

  /** Weeks the player cannot ride: hurt in a fall (負傷) or suspended (騎乗停止); 0 when free to ride. */
  weeksOut(): number {
    const s = this.state;
    const until = Math.max(s.injured?.[s.playerId] ?? 0, s.suspensions?.[s.playerId] ?? 0);
    return Math.max(0, until - s.week - (s.done.length > 0 ? 1 : 0));
  }

  /** 治るまでスキップ: the weeks go by (the others race, retire, debut) until the player may ride again. Returns the weeks skipped. */
  skipUntilRecovered(onWeek?: (done: number, total: number) => void): number {
    const total = this.weeksOut();
    let n = 0;
    // an accepted ride is run first: skipping is for a week with nothing to ride
    while (this.weeksOut() > 0 && n < 120 && this.pendingRides().length === 0) {
      this.advanceWeek();
      n++;
      onWeek?.(n, total);
    }
    return n;
  }

  /** All races of the week are done (the player's rides must be run first). */
  get weekComplete(): boolean {
    return this.state.races.every((r) => this.state.done.includes(r.id));
  }

  /** Next week: recovery, ageing at the turn of the year, new bookings and offers. */
  advanceWeek(): void {
    if (this.pendingRides().length > 0) throw new Error('CareerManager: ride the accepted races first');
    this.simulateOtherRaces();
    const rng = new RandomGenerator(`${this.state.seed}:recovery:${this.state.week}`);
    for (const h of this.state.horses) {
      if (h.retired) continue;
      if (h.plan) settlePlan(this.state, h, null);
      const r = weeklyRecovery(h.fatigue, h.condition, rng);
      h.fatigue = r.fatigue;
      h.condition = r.condition;
    }
    this.state.week++;
    if (this.state.week % WEEKS_PER_YEAR === 0) closeSeason(this.state);
    const full = this.ctx.calendar.slotsAt !== undefined;
    if (this.state.week % WEEKS_PER_YEAR === 0) yearEnd(this.state, new RandomGenerator(`${this.state.seed}:year:${this.state.week}`), full ? 0 : undefined, full);
    if (full) weeklyRetirements(this.state, new RandomGenerator(`${this.state.seed}:retire:${this.state.week}`));
    if (full) {
      weeklyStaffRetirements(this.state, new RandomGenerator(`${this.state.seed}:staff:${this.state.week}`));
      staffTurnover(this.state, new RandomGenerator(`${this.state.seed}:newstaff:${this.state.week}`));
    }
    if (full && this.state.week % WEEKS_PER_YEAR === 0) pruneRetired(this.state);
    if (full) debutHorses(this.state, new RandomGenerator(`${this.state.seed}:debut:${this.state.week}`));
    checkAchievements(this.state);
    introduceTrainers(this.state);
    this.prepareWeek();
  }
}

function clamp(v: number): number {
  return Math.round(Math.min(100, Math.max(0, v)) * 10) / 10;
}
