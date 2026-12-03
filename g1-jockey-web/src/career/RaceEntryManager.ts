import { RandomGenerator } from '../core/RandomGenerator';
import { MAX_FATIGUE_TO_RACE } from '../horse/HorseCondition';
import type { RaceSlot } from './CalendarManager';
import { apprenticeAllowance, horseRating, reputation } from './CareerProgression';
import { CENTER_VENUES, type CareerHorse, type CareerJockey, type CareerRace, type CareerState, type HorseClass, type RaceClass, type TrainerStyle } from './CareerTypes';
import { ensureHistorical } from './HistoricalCareer';
import { instructionFor } from './TrainerRelations';
import { isSuspended } from './RideOfferManager';
import { lastDistanceOf } from './Suggestions';

export const FIELD_SIZE = 14;
/** Starters in a race: what the programme allows (capped), at least 8 where it can be had. */
export const fieldSizeOf = (slot: RaceSlot): number => Math.max(8, Math.min(16, slot.maxRunners ?? FIELD_SIZE));
/** The most rides the player takes in one day (the jockeys of the real JRA ride up to about ten). */
export const MAX_RIDES_PER_DAY = 8;

/** Shared across the races of a week as they are built: horses already entered and the player's rides each day. */
export interface WeekBuild {
  taken: Set<string>;
  rides: Map<string, number>;
}

/**
 * Minimum reputation the connections accept for a jockey they have no
 * relationship with, by race class — a rookie does not get G1 rides.
 * Being the horse's main jockey (主戦) overrides it.
 */
export const MIN_REPUTATION: Record<RaceClass, number> = { maiden: -99, c1: -99, c2: 2, c3: 5, open: 8, g3: 14, g2: 19, g1: 26 };
/** How readily a stable books a young jockey for its lower-grade rides (the master's 個性). */
export const HOME_BOOKING: Record<TrainerStyle, number> = { mentor: 1, winner: 0.7, closed: 0.55 };
/** Extra reputation a stable asks of the player (not its 主戦) before a ride in a class. */
export const STYLE_REP_BAR: Record<TrainerStyle, number> = { mentor: 0, winner: 4, closed: 6 };
/** A stable's pull on the player's booking: a mentor looks out for the apprentice, a closed one does not. */
export const STYLE_PULL: Record<TrainerStyle, number> = { mentor: 4, winner: 0, closed: -10 };
export const styleOf = (state: CareerState, trainerId: string): TrainerStyle => state.trainers.find((t) => t.id === trainerId)?.style ?? 'winner';

/** Score bonus for the home stable's horses getting a place in a lower-grade field. */
export const HOME_ENTRY_BONUS: Record<TrainerStyle, number> = { mentor: 14, winner: 10, closed: 8 };

/** +4 for a stable's home courses, -4 away (a long trip), 0 where unknown. */
export function centerFit(state: CareerState, trainerId: string, venueId: string): number {
  const c = state.trainers.find((t) => t.id === trainerId)?.center;
  if (!c) return 0;
  if (CENTER_VENUES[c].includes(venueId)) return 4;
  const other = c === 'miho' ? 'ritto' : 'miho';
  return CENTER_VENUES[other].includes(venueId) ? -4 : 0;
}

/** Chance the player is free for a given race of a full day (the other races of the day take the player too). */
export const PLAYER_AVAILABILITY = 0.55;

/** Chance an AI jockey is available for a given race (riding elsewhere otherwise). */
export const AI_AVAILABILITY = 0.62;

const horseClassFor = (rc: RaceClass): HorseClass => (rc === 'maiden' || rc === 'c1' || rc === 'c2' || rc === 'c3' ? rc : 'open');

/** Picks the field for a race slot: eligible, rested horses of the right class (spec §12 出走). */
export function selectField(state: CareerState, slot: RaceSlot, rng: RandomGenerator, taken?: Set<string>): CareerHorse[] {
  const cls = horseClassFor(slot.raceClass);
  // 新馬戦: only horses that have never raced (and are not yet past the age of a maiden)
  // 障害: only jumpers run in a steeplechase, and jumpers run in nothing else
  const eligible = state.horses.filter((h) => !h.retired && (h.jumper === true) === (slot.jump === true) && h.horseClass === cls && !taken?.has(h.data.id) && (!slot.newcomer || (h.record.starts === 0 && (h.ageWeeks0 + state.week) / 52 < 3.6)) && h.fatigue <= MAX_FATIGUE_TO_RACE && !(h.plan?.restUntil !== undefined && h.plan.restUntil > state.week));
  const scored = eligible.map((h) => {
    const r = horseRating(h, state.week);
    // Graded races take the best; others are a mix, depending on each stable's plans.
    const noise = slot.raceClass === 'g1' ? rng.gaussian(0, 2) : slot.raceClass === 'g2' || slot.raceClass === 'g3' ? rng.gaussian(0, 4) : rng.gaussian(0, 12);
    // the home stable (所属厩舎) sends its horses to the lower-grade races where its apprentice can ride them
    const lower = slot.raceClass === 'maiden' || slot.raceClass === 'c1' || slot.raceClass === 'c2';
    const homeBonus = lower && h.trainerId === state.homeTrainerId ? HOME_ENTRY_BONUS[styleOf(state, h.trainerId)] : 0;
    // 美浦・栗東: a stable sends its horses first to the courses near its own centre (graded races draw from both)
    const graded = slot.raceClass === 'g1' || slot.raceClass === 'g2' || slot.raceClass === 'g3';
    const near = slot.venueId && !graded ? centerFit(state, h.trainerId, slot.venueId) : 0;
    // 進言 that the connections accepted: a graded race, or a different distance, is looked for in the next entry
    let plan = 0;
    if (h.plan?.graded) plan += graded ? 10 : -8;
    if (h.plan?.distance) {
      const ref = lastDistanceOf(state, h) ?? (h.data.aptitudes.distance.min + h.data.aptitudes.distance.max) / 2;
      plan += h.plan.distance === 'shorter' ? (slot.distance < ref - 150 ? 10 : -6) : slot.distance > ref + 150 ? 10 : -6;
    }
    return { h, s: r + 0.002 * h.record.earnings + noise + homeBonus + near + plan };
  });
  scored.sort((a, b) => b.s - a.s);
  return scored.slice(0, fieldSizeOf(slot)).map((x) => x.h);
}

/** Whether a stable knows the player (older saves: everyone does). */
export const knows = (state: CareerState, trainerId: string): boolean => !state.knownTrainers || state.knownTrainers.includes(trainerId);

/** How much a horse's connections want a given jockey (owner policy, trust, record). */
export function jockeyDesirability(state: CareerState, h: CareerHorse, j: CareerJockey, rng: RandomGenerator, strength = 0.5): number {
  const owner = state.owners.find((o) => o.id === h.ownerId)!;
  const rep = reputationOf(state, j);
  let trust: number;
  if (j.isPlayer) {
    trust =
      0.15 * ((state.trust.trainers[h.trainerId] ?? 30) + (state.trust.owners[h.ownerId] ?? 30)) -
      9 +
      3 * Math.min(3, h.playerRides) +
      7 * apprenticeAllowance(j) + // the weight allowance is why trainers book apprentices
      STYLE_PULL[styleOf(state, h.trainerId)];
  } else {
    trust = 5;
  }
  // 上手い騎手にはいい馬が集まる: the stronger the horse (0 = weakest of the field, 1 = best), the more the connections weigh the jockey's name and skill
  const repW = (owner.policy === 'bigName' ? 1.5 : 1) * (0.6 + 0.8 * strength);
  const trustW = owner.policy === 'loyal' ? 1.5 : 1;
  // a jockey of the horse's own centre (美浦 / 栗東) is the more natural booking
  const tie = j.center && j.center === state.trainers.find((t) => t.id === h.trainerId)?.center ? 3 : 0;
  return repW * rep + trustW * trust + tie + rng.gaussian(0, 12);
}

/**
 * Builds a race: field, gate draw, jockey bookings and trainer instructions.
 * Better horses choose first; a main jockey (主戦) rides if available; other
 * AI jockeys are only sometimes available, so a rookie gets the leftover rides.
 */
/**
 * 同じ日は同じ競馬場: a jockey rides at one course a day. Each AI jockey is placed at one of the day's courses
 * (the courses of their own centre, 美浦 or 栗東, three times as likely), the same way every time it is asked.
 */
export interface DayInfo {
  /** The courses racing that date. */
  venues: string[];
  /** Those with a graded race (重賞・GI) that day. */
  graded: string[];
}
export type DayVenues = Map<string, DayInfo>;

/** Reputations of the whole roster for the running week, worked out once (the booking of a day's races asks many times). */
const repCache = new WeakMap<CareerState, { week: number; map: Map<string, number>; cutoff: number }>();
export function clearRepCache(state: CareerState): void {
  repCache.delete(state);
}
function repsOf(state: CareerState) {
  let c = repCache.get(state);
  if (!c || c.week !== state.week) {
    const map = new Map(state.jockeys.map((j) => [j.id, reputation(j, state.week)] as const));
    const sorted = state.jockeys.filter((j) => !j.retired).map((j) => map.get(j.id)!).sort((a, b) => b - a);
    c = { week: state.week, map, cutoff: sorted[Math.floor(sorted.length / 3)] ?? 0 };
    repCache.set(state, c);
  }
  return c;
}
export const reputationOf = (state: CareerState, j: CareerJockey): number => repsOf(state).map.get(j.id) ?? reputation(j, state.week);

/** Whether a jockey is among the better third of the roster (by name and skill): they travel to the big races. */
function isTopJockey(state: CareerState, j: CareerJockey): boolean {
  return reputationOf(state, j) >= repsOf(state).cutoff;
}

export function venueOnDate(state: CareerState, j: CareerJockey, date: string, day: DayInfo): string {
  const venues = day.venues;
  if (venues.length <= 1) return venues[0] ?? '';
  const rng = new RandomGenerator(`${state.seed}:day:${j.id}:${date}`);
  const top = day.graded.length > 0 && isTopJockey(state, j);
  const weights = venues.map((v) => {
    // a graded race draws jockeys of both centres, the good ones above all (栗東の騎手が関東の重賞に乗りに来る)
    if (day.graded.includes(v)) return top ? 12 : 4;
    return j.center && CENTER_VENUES[j.center].includes(v) ? 3 : 1;
  });
  let x = rng.next() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < venues.length; i++) {
    x -= weights[i]!;
    if (x < 0) return venues[i]!;
  }
  return venues[venues.length - 1]!;
}

/** The courses of each date among a week's races (and which of them have a graded race). */
export function dayVenuesOf(slots: readonly { date?: string | undefined; venueId?: string | undefined; raceClass?: RaceClass | undefined }[]): DayVenues {
  const out: DayVenues = new Map();
  for (const s of slots) {
    if (!s.date || !s.venueId) continue;
    const d = out.get(s.date) ?? { venues: [], graded: [] };
    if (!d.venues.includes(s.venueId)) d.venues.push(s.venueId);
    if ((s.raceClass === 'g1' || s.raceClass === 'g2' || s.raceClass === 'g3') && !d.graded.includes(s.venueId)) d.graded.push(s.venueId);
    d.venues.sort();
    out.set(s.date, d);
  }
  return out;
}

export function buildCareerRace(state: CareerState, slot: RaceSlot, index: number, dayVenues?: DayVenues, week?: WeekBuild): CareerRace | null {
  const playerRep = reputation(state.jockeys.find((j) => j.isPlayer)!, state.week);
  const id = `w${state.week}-r${index + 1}`;
  const rng = new RandomGenerator(`${state.seed}:${id}`);
  const field = selectField(state, slot, rng, week?.taken);
  if (slot.historical) {
    // that year's real winner of this GI runs in it
    const real = ensureHistorical(state, slot.historical, rng.fork('historical'));
    if (!field.includes(real)) field.splice(Math.min(field.length, fieldSizeOf(slot) - 1), 1, real);
  }
  if (field.length < 6) return null;
  for (const h of field) week?.taken.add(h.data.id);
  // with a larger roster each jockey rides in fewer races: the number free for a race stays about what the 18-jockey roster gave
  const here = (j: CareerJockey): boolean => {
    const dv = slot.date && slot.venueId ? dayVenues?.get(slot.date) : undefined;
    return !dv || dv.venues.length <= 1 || venueOnDate(state, j, slot.date!, dv) === slot.venueId;
  };
  const pool = state.jockeys.filter((j) => !isSuspended(state, j.id) && (j.isPlayer || here(j)));
  const availability = Math.min(AI_AVAILABILITY, (AI_AVAILABILITY * 18) / Math.max(1, pool.length - 1));
  const playerDay = week && slot.date ? (week.rides.get(slot.date) ?? 0) : 0;
  const available = new Set(pool.filter((j) => (j.isPlayer ? playerDay < MAX_RIDES_PER_DAY && (!week || rng.chance(PLAYER_AVAILABILITY)) : rng.chance(availability))).map((j) => j.id));
  const booked = new Map<string, string>(); // horseId -> jockeyId
  const order = [...field].sort((a, b) => horseRating(b, state.week) - horseRating(a, state.week));
  for (const [rank, h] of order.entries()) {
    const strength = order.length > 1 ? 1 - rank / (order.length - 1) : 0.5;
    if (h.mainJockeyId && available.has(h.mainJockeyId)) {
      booked.set(h.data.id, h.mainJockeyId);
      available.delete(h.mainJockeyId);
      continue;
    }
    // The home stable (所属厩舎) gives its own apprentice its lower-grade rides.
    const lowerGrade = slot.raceClass === 'maiden' || slot.raceClass === 'c1' || slot.raceClass === 'c2';
    if (lowerGrade && h.trainerId === state.homeTrainerId && available.has(state.playerId) && rng.chance(HOME_BOOKING[styleOf(state, h.trainerId)])) {
      booked.set(h.data.id, state.playerId);
      available.delete(state.playerId);
      continue;
    }
    const cands = state.jockeys.filter(
      (j) => available.has(j.id) && (!j.isPlayer || (knows(state, h.trainerId) && (playerRep >= MIN_REPUTATION[slot.raceClass] + STYLE_REP_BAR[styleOf(state, h.trainerId)] || h.mainJockeyId === j.id))),
    );
    if (cands.length === 0) {
      // nobody free: a jockey from outside the roster is not modelled; use any AI not in this race
      const busy = new Set(booked.values());
      const any = state.jockeys.find((j) => !j.isPlayer && !busy.has(j.id) && !isSuspended(state, j.id));
      if (any) booked.set(h.data.id, any.id);
      continue;
    }
    let best = cands[0]!;
    let bestScore = -Infinity;
    for (const j of cands) {
      const sc = jockeyDesirability(state, h, j, rng, strength);
      if (sc > bestScore) {
        best = j;
        bestScore = sc;
      }
    }
    booked.set(h.data.id, best.id);
    available.delete(best.id);
  }
  const gates = [...field];
  for (let i = gates.length - 1; i > 0; i--) {
    const k = rng.int(0, i);
    [gates[i], gates[k]] = [gates[k]!, gates[i]!];
  }
  const runners = gates.filter((h) => booked.has(h.data.id));
  if (week && slot.date && [...booked.values()].includes(state.playerId)) week.rides.set(slot.date, (week.rides.get(slot.date) ?? 0) + 1);
  return {
    id,
    week: state.week,
    name: slot.name,
    raceClass: slot.raceClass,
    courseId: slot.courseId,
    distance: slot.distance,
    going: slot.going,
    horseIds: runners.map((h) => h.data.id),
    jockeyIds: runners.map((h) => booked.get(h.data.id)!),
    instructions: runners.map((h) => h.plan?.tactic ?? instructionFor(h, rng)),
    seed: `${state.seed}:${id}`,
    ...(slot.venueId ? { venueId: slot.venueId } : {}),
    ...(slot.date ? { date: slot.date } : {}),
    ...(slot.raceNo ? { raceNo: slot.raceNo } : {}),
    ...(slot.jump ? { jump: true } : {}),
    ...(slot.label ? { label: slot.label } : {}),
  };
}

/** If the player turns a ride down, the connections book the best available AI jockey instead. */
export function rebookWithoutPlayer(state: CareerState, race: CareerRace, horseId: string, dayVenues?: DayVenues): void {
  const i = race.horseIds.indexOf(horseId);
  if (i < 0 || race.jockeyIds[i] !== state.playerId) return;
  const rng = new RandomGenerator(`${race.seed}:rebook`);
  const busy = new Set(race.jockeyIds);
  const h = state.horses.find((x) => x.data.id === horseId)!;
  const dv = race.date && race.venueId ? dayVenues?.get(race.date) : undefined;
  const cands = state.jockeys.filter((j) => !j.isPlayer && !busy.has(j.id) && !isSuspended(state, j.id) && (!dv || dv.venues.length <= 1 || venueOnDate(state, j, race.date!, dv) === race.venueId));
  cands.sort((a, b) => jockeyDesirability(state, h, b, rng) - jockeyDesirability(state, h, a, rng));
  race.jockeyIds[i] = cands[0]?.id ?? state.jockeys.find((j) => !j.isPlayer && !busy.has(j.id) && !isSuspended(state, j.id))?.id ?? race.jockeyIds[i]!;
}

/**
 * デビュー戦: a new career always starts with a ride for the home stable (所属厩舎), whatever its 個性: if no
 * home horse was booked to the player in week 0, one runs in a lower-grade race with the player up.
 */
export function ensureDebutRide(state: CareerState): void {
  if (state.week !== 0) return;
  const mine = (r: CareerRace) => r.jockeyIds.includes(state.playerId);
  if (state.races.some(mine)) return;
  const lower: RaceClass[] = ['maiden', 'c1', 'c2'];
  for (const r of state.races) {
    if (!lower.includes(r.raceClass)) continue;
    const cls = horseClassFor(r.raceClass);
    // a home horse already in the field: just take the ride
    const inField = r.horseIds.findIndex((id) => state.horses.find((h) => h.data.id === id)?.trainerId === state.homeTrainerId);
    if (inField >= 0) {
      r.jockeyIds[inField] = state.playerId;
      return;
    }
    const home = state.horses
      .filter((h) => !h.retired && h.trainerId === state.homeTrainerId && h.horseClass === cls && h.fatigue <= MAX_FATIGUE_TO_RACE && !r.horseIds.includes(h.data.id))
      .sort((a, b) => horseRating(b, state.week) - horseRating(a, state.week))[0];
    if (!home) continue;
    // the home horse takes the place of the field's weakest runner
    const weakest = r.horseIds.map((id, i) => ({ i, v: horseRating(state.horses.find((h) => h.data.id === id)!, state.week) })).sort((a, b) => a.v - b.v)[0]!.i;
    r.horseIds[weakest] = home.data.id;
    r.jockeyIds[weakest] = state.playerId;
    r.instructions[weakest] = instructionFor(home, new RandomGenerator(`${r.seed}:debut`));
    return;
  }
}
