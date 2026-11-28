import { RandomGenerator } from '../core/RandomGenerator';
import { classOf, demotedEarnings, earningsGain, eligibleForClass, LAST_DEMOTION_YEAR, summerStart, type ClassKey } from './ClassSystem';
import { g1Runnings, g1Winners, historicalCenter, historicalHorse, overseasVisitor, type HistoryFile, type HistoryHorse } from './Historical';
import { createCrop, formOn, foundationParents, suitability, type Parent, type WorldHorse } from './Horses';
import { ageJockey, apprenticeAllowance, createPeople, turnOverPeople, type Center, type WorldJockey, type WorldTrainer } from './People';
import { programFor, type G1Running, type ProgramFile, type ProgramRace } from './Program';

/**
 * The racing world (Phase 10-C): every JRA race of a season from the 2026 programme, run with the
 * quick result model, over a population of fictional horses and the historical GI winners.
 *
 * - Historical mode: each GI of 2000–2026 is won by its real winner (it is always entered), the
 *   other places and every other race come from the model. IF mode: nothing is forced.
 *   The two modes are separate worlds (own seed, own log, own save slot).
 * - Entries: a horse is ready again some weeks after a race; on a race day it enters the race that
 *   suits it best among those it is eligible for (section, age, sex, class from 収得賞金). A race
 *   with more entries than its field size takes, for open races, the highest 収得賞金 first, for
 *   the others the longest rested first and then a draw (抽選).
 * - Results: form (rating × growth curve) × suitability (surface, distance) × rider, plus noise;
 *   handicaps pull the field together. 収得賞金 and class move by the rules of ClassSystem.
 */
export type WorldMode = 'historical' | 'if';
export const WORLD_VERSION = 1;

export interface PlaceEntry {
  horseId: string;
  horseName: string;
  jockeyId: string;
  trainerId: string;
  /** A real (historical) horse. */
  real: boolean;
}

export interface StoredResult {
  raceId: string;
  date: string;
  venue: string;
  name: string | null;
  grade: string | null;
  g1Code: string | null;
  classLabel: string;
  surface: string;
  distance: number;
  runners: number;
  /** 1st–3rd. */
  top: PlaceEntry[];
  /** The winner was set by history (historical mode). */
  forced: boolean;
}

export interface YearLog {
  year: number;
  races: number;
  starts: number;
  /** Races that drew fewer than 5 runners. */
  shortFields: number;
  oversubscribed: number;
  /** Horses that dropped a class by 降級 (until 2018). */
  demoted: number;
  debuts: number;
  retired: number;
  newStallions: number;
  /** Horses of each class on 31 December. */
  classes: Record<ClassKey, number>;
  /** Graded races (results 1st–3rd). */
  graded: StoredResult[];
  /** Races and starts by `${section}|${age}|${class}`. */
  fields: Record<string, [number, number]>;
  /** Leading jockeys and trainers of the season (wins that year). */
  leaders: { jockeys: { id: string; wins: number; rides: number }[]; trainers: { id: string; wins: number }[] };
}

export interface WorldState {
  version: number;
  seed: string;
  mode: WorldMode;
  startYear: number;
  /** The next season to run. */
  year: number;
  cropSize: number;
  horses: WorldHorse[];
  jockeys: WorldJockey[];
  trainers: WorldTrainer[];
  sires: Parent[];
  dams: Parent[];
  log: YearLog[];
  usedNames: string[];
  serial: number;
  /** Notable horses that left the active population are kept; the rest only counted. */
  pruned: number;
  /** Overseas-trained GI winners that visited (by name). */
  visitors: WorldHorse[];
}

export interface WorldContext {
  template: ProgramFile;
  history: HistoryFile | null;
  /** Called for every race before its result is applied (for checks and the career). */
  onRace?: (race: ProgramRace, field: readonly WorldHorse[], order: readonly WorldHorse[], riders: ReadonlyMap<WorldHorse, WorldJockey>) => void;
}

export interface WorldOptions {
  seed: string;
  mode: WorldMode;
  startYear?: number;
  /** Foals per year (JRA registers about 4,500 a year; 4,200 keeps the fields full). */
  cropSize?: number;
  jockeys?: number;
  trainers?: number;
}

const DAY = 86_400_000;
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);
const EAST = new Set(['tokyo', 'nakayama', 'fukushima', 'niigata', 'sapporo', 'hakodate']);
const BURN_IN = 2;
/** The peak rating a trainer wants before running a horse up into a class. */
const CLASS_RATING: Record<ClassKey, number> = { newcomer: 0, maiden: 0, win1: 0, win2: 55, win3: 60, open: 64 };
/** Most rides a jockey takes on one day. */
const RIDES_PER_DAY = 10;

/** The class a horse runs in (jump racing has its own: 障害未勝利 until a jump win). */
export function horseClass(h: WorldHorse): ClassKey {
  return classOf(h.starts, h.earnings);
}

function isProtected(h: WorldHorse, year: number): boolean {
  return !!h.historical && h.historical.g1.some((g) => g.year >= year);
}

/** May the horse run in this race (ignoring rest)? */
export function eligible(h: WorldHorse, r: ProgramRace, year: number): boolean {
  if (h.status !== 'active' && h.status !== 'unraced') return false;
  const age = year - h.birthYear;
  const a = r.age;
  if (a === '2' ? age !== 2 : a === '3' ? age !== 3 : a === '3+' ? age < 3 : age < 4) return false;
  if (r.fillies && h.sex !== 'filly') return false;
  if (r.section === 'jump') {
    if (!h.jumper) return false;
    return r.class === 'maiden' ? h.jumpWins === 0 : h.jumpWins > 0;
  }
  if (h.jumper) return false;
  return eligibleForClass(horseClass(h), r.class);
}

function newWorldHorses(state: WorldState, rng: RandomGenerator, birthYear: number, history: HistoryFile | null, used: Set<string>): WorldHorse[] {
  const active = state.trainers.filter((t) => t.retiredYear === null);
  const sireMean = state.sires.reduce((a, s) => a + s.rating, 0) / Math.max(1, state.sires.length);
  const damMean = state.dams.reduce((a, s) => a + s.rating, 0) / Math.max(1, state.dams.length);
  const real = (history?.horses ?? []).filter((h) => h.birthYear === birthYear && !h.overseas);
  const crop = createCrop(rng.fork(`crop:${birthYear}`), {
    birthYear,
    size: Math.max(0, state.cropSize - real.length),
    sires: state.sires,
    dams: state.dams,
    sireMean,
    damMean,
    trainers: active,
    used,
    serial: () => state.serial++,
  });
  for (const h of real) {
    const center: Center = historicalCenter(h.name);
    const pool = active.filter((t) => t.center === center).sort((a, b) => b.quality - a.quality);
    const t = pool[Math.floor(rng.next() * Math.min(25, pool.length))] ?? active[0]!;
    crop.push(historicalHorse(h, t));
  }
  return crop;
}

/** Earnings and a record for horses that were already racing when the world starts. */
function warmStart(rng: RandomGenerator, h: WorldHorse, year: number): boolean {
  const age = year - h.birthYear;
  if (age <= 2) return true;
  const survive = { 3: 0.75, 4: 0.5, 5: 0.38, 6: 0.26, 7: 0.15, 8: 0.07 }[age] ?? 0;
  const keep = h.historical ? isProtected(h, year) || age <= 5 : rng.chance(Math.min(1, survive * (0.4 + (h.rating / 55) ** 3)));
  if (!keep) return false;
  const r = formOn(h, `${year}-01-01`) / (age >= 4 ? 1 : 1.04);
  // (older horses still racing have won at least once: winless ones left after their 3-year-old summer)
  const e = r < 44 && age === 3 ? 0 : r < 50 ? 400 : r < 55 ? 900 : r < 60 ? 1400 : 1600 + (r - 60) * 120;
  h.earnings = age === 3 && rng.chance(0.3) ? 0 : Math.round(e / 10) * 10;
  if (h.historical && age >= 4) h.earnings = Math.max(h.earnings, 2000);
  h.starts = (age - 2) * 6;
  h.wins = Math.round(h.earnings / 450);
  h.status = 'active';
  h.debutDate = `${h.birthYear + 2}-09-01`;
  h.nextReady = `${year}-01-01`;
  if (age >= 4 && h.jump >= 60 && h.earnings <= 900 && rng.chance(0.3) && !h.historical) h.jumper = true;
  return true;
}

/** A new world. Two seasons before `startYear` are run first so that classes settle. */
export function createWorld(o: WorldOptions, ctx: WorldContext): WorldState {
  const startYear = o.startYear ?? 2000;
  const first = startYear - BURN_IN;
  const rng = new RandomGenerator(`world:${o.mode}:${o.seed}`);
  const people = createPeople({ seed: `${o.mode}:${o.seed}`, year: first, jockeys: o.jockeys, trainers: o.trainers });
  const used = new Set<string>([...(ctx.history?.horses.map((h) => h.name) ?? [])]);
  const state: WorldState = {
    version: WORLD_VERSION,
    seed: o.seed,
    mode: o.mode,
    startYear,
    year: first,
    cropSize: o.cropSize ?? 4200,
    horses: [],
    jockeys: people.jockeys,
    trainers: people.trainers,
    sires: foundationParents(rng.fork('sires'), 40, 'sire'),
    dams: foundationParents(rng.fork('dams'), 600, 'dam'),
    log: [],
    usedNames: [],
    serial: 1,
    pruned: 0,
    visitors: [],
  };
  for (let by = first - 8; by <= first; by++) {
    for (const h of newWorldHorses(state, rng, by, ctx.history, used)) {
      if (warmStart(rng, h, first)) state.horses.push(h);
    }
  }
  state.usedNames = [...used];
  for (let y = first; y < startYear; y++) simulateYear(state, ctx);
  state.log = [];
  return state;
}

interface DayRace {
  race: ProgramRace;
  entries: WorldHorse[];
  /** Entries shut out (除外). */
  excluded?: number;
}

/** Runs the next season of the world and returns its log. */
export function simulateYear(state: WorldState, ctx: WorldContext): YearLog {
  const year = state.year;
  const rng = new RandomGenerator(`world:${state.mode}:${state.seed}:${year}`);
  const runnings: G1Running[] = ctx.history ? g1Runnings(ctx.history) : [];
  const program = programFor(ctx.template, year, runnings);
  const winners = ctx.history ? g1Winners(ctx.history) : new Map<string, string>();
  const byName = new Map(state.horses.filter((h) => h.historical).map((h) => [h.name, h]));
  const overseas = new Map((ctx.history?.horses ?? []).filter((h) => h.overseas).map((h) => [h.name, h]));
  const trainers = new Map(state.trainers.map((t) => [t.id, t]));
  const log: YearLog = { year, races: 0, starts: 0, shortFields: 0, oversubscribed: 0, demoted: 0, debuts: 0, retired: 0, newStallions: 0, classes: { newcomer: 0, maiden: 0, win1: 0, win2: 0, win3: 0, open: 0 }, graded: [], fields: {}, leaders: { jockeys: [], trainers: [] } };

  startOfYear(state, rng, year, program);
  const jWins0 = new Map(state.jockeys.map((j) => [j.id, [j.wins, j.rides] as const]));
  const tWins0 = new Map(state.trainers.map((t) => [t.id, t.wins]));
  // the dates of each historical horse's GI runs this year (it is kept fresh for them)
  const targets = new Map<string, string[]>();
  for (const r of program) {
    if (!r.g1Code || r.notYetG1) continue;
    const w = winners.get(`${r.g1Code}-${year}`);
    if (w && byName.has(w)) targets.set(w, [...(targets.get(w) ?? []), r.date]);
  }
  const lastMaiden3 = program.filter((r) => r.section === 'flat' && r.class === 'maiden' && r.age === '3').reduce((a, r) => (r.date > a ? r.date : a), `${year}-01-01`);
  const demoteOn = year <= LAST_DEMOTION_YEAR ? summerStart(year) : null;
  let demoted = false;
  let maidensCut = false;

  const days = new Map<string, ProgramRace[]>();
  for (const r of program) days.set(r.date, [...(days.get(r.date) ?? []), r]);
  for (const [date, races] of [...days].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    if (demoteOn && !demoted && date >= demoteOn) {
      // 降級: four-year-olds' 収得賞金 is halved at the start of the summer meetings
      for (const h of state.horses) {
        if (h.status !== 'active' || year - h.birthYear !== 4 || h.jumper) continue;
        const was = horseClass(h);
        h.earnings = demotedEarnings(h.earnings);
        if (horseClass(h) !== was) log.demoted++;
      }
      demoted = true;
    }
    if (!maidensCut && date > lastMaiden3) {
      // no 3-year-old maiden races are left: winless three-year-olds leave JRA racing
      for (const h of state.horses) {
        if ((h.status === 'active' || h.status === 'unraced') && year - h.birthYear === 3 && h.earnings === 0 && !h.jumper && !isProtected(h, year)) {
          h.status = 'retired';
          h.retiredYear = year;
          log.retired++;
        }
      }
      maidensCut = true;
    }
    runDay(state, rng, date, races, year, { winners, byName, overseas, targets, trainers, log, ridesToday: new Map(), onRace: ctx.onRace });
  }
  log.leaders = {
    jockeys: state.jockeys
      .map((j) => ({ id: j.id, wins: j.wins - (jWins0.get(j.id)?.[0] ?? 0), rides: j.rides - (jWins0.get(j.id)?.[1] ?? 0) }))
      .sort((a, b) => b.wins - a.wins)
      .slice(0, 10),
    trainers: state.trainers
      .map((t) => ({ id: t.id, wins: t.wins - (tWins0.get(t.id) ?? 0) }))
      .sort((a, b) => b.wins - a.wins)
      .slice(0, 10),
  };
  endOfYear(state, rng, year, log, ctx);
  state.log.push(log);
  state.year = year + 1;
  return log;
}

function startOfYear(state: WorldState, rng: RandomGenerator, year: number, program: ProgramRace[]): void {
  const firstNewcomer = program.find((r) => r.class === 'newcomer' && r.age === '2')?.date ?? `${year}-06-06`;
  for (const h of state.horses) {
    const age = year - h.birthYear;
    if (h.status === 'unraced' && age === 2 && !h.nextReady) {
      // debut: early types and good ones from June of the 2-year-old season, the rest later
      const early = h.growth === 'early' ? 50 : h.growth === 'late' ? -40 : 0;
      // (most debut in the 2-year-old newcomer races, June–December; the late ones in January–February)
      const days = Math.round(Math.max(0, rng.gaussian(125 - early - (h.rating - 47) * 2.5, 70)));
      h.nextReady = h.historical ? addDays(firstNewcomer, Math.min(days, 150)) : rng.chance(0.05) ? null : addDays(firstNewcomer, Math.min(days, 255));
    }
    if (h.historical) {
      const jumpG1 = h.historical.g1.filter((g) => g.code === 'ngj' || g.code === 'daishogai').map((g) => g.year);
      if (jumpG1.length && Math.min(...jumpG1) <= year + 1 && age >= 3) h.jumper = true;
    }
  }
}

interface DayCtx {
  winners: Map<string, string>;
  byName: Map<string, WorldHorse>;
  overseas: Map<string, HistoryHorse>;
  targets: Map<string, string[]>;
  trainers: Map<string, WorldTrainer>;
  log: YearLog;
  ridesToday: Map<WorldJockey, number>;
  onRace: WorldContext['onRace'];
}

function runDay(state: WorldState, rng: RandomGenerator, date: string, races: ProgramRace[], year: number, c: DayCtx): void {
  const day: DayRace[] = races.map((race) => ({ race, entries: [] }));
  // historical horses are entered in their GI first
  const forced = new Map<DayRace, WorldHorse>();
  for (const d of day) {
    if (!d.race.g1Code || d.race.notYetG1) continue;
    const w = c.winners.get(`${d.race.g1Code}-${year}`);
    if (!w) continue;
    // an overseas-trained winner comes over for its race in either mode
    const visitor = c.overseas.get(w);
    if (visitor) {
      let v = state.visitors.find((x) => x.name === w);
      if (!v) state.visitors.push((v = overseasVisitor(visitor)));
      d.entries.push(v);
      if (state.mode === 'historical') forced.set(d, v);
      continue;
    }
    const h = c.byName.get(w);
    if (state.mode === 'historical' && h && (h.status === 'active' || h.status === 'unraced')) {
      d.entries.push(h);
      forced.set(d, h);
    }
  }
  const taken = new Set(day.flatMap((d) => d.entries));
  const alternatives = new Map<WorldHorse, DayRace[]>();
  const spare: { h: WorldHorse; d: DayRace; s: number }[] = [];
  for (const h of state.horses) {
    if (taken.has(h) || !h.nextReady || h.nextReady > date) continue;
    if (h.status !== 'active' && h.status !== 'unraced') continue;
    const tg = h.historical ? c.targets.get(h.name) : undefined;
    if (tg?.some((t) => t > date && daysBetween(date, t) < 28)) continue; // kept fresh for its GI
    const waited = daysBetween(h.nextReady, date);
    const options: { d: DayRace; s: number }[] = [];
    const cls = horseClass(h);
    for (const d of day) {
      const r = d.race;
      if (!eligible(h, r, year)) continue;
      let s = suitability(h, r.surface, r.distance);
      // its own class first; running up only when the stable rates it good enough for that class
      if (cls === 'newcomer' && r.class === 'maiden') s *= 0.92;
      else if (r.class !== cls) s *= h.rating >= CLASS_RATING[r.class] ? 1.02 : 0.72;
      // graded races: the horses with the earnings to get in aim for them (young ones try anyway)
      if (r.grade && r.class === 'open') {
        const need = r.grade === 'G1' || r.grade === 'JG1' ? 3000 : r.grade === 'G2' || r.grade === 'JG2' ? 2000 : 1600;
        if (h.earnings >= need || r.age === '2' || r.age === '3') s *= 1.06;
      }
      // the stable's centre: the nearer meetings a little more often
      if ((h.center === 'miho') !== EAST.has(r.venue)) s *= 0.96;
      s *= 1 + rng.gaussian(0, 0.03);
      options.push({ d, s });
    }
    options.sort((a, b) => b.s - a.s);
    const ok = options.filter((o, i) => o.s >= 0.9 || (i === 0 && waited > 35));
    if (ok.length) {
      ok[0]!.d.entries.push(h);
      alternatives.set(h, ok.slice(1, 4).filter((o) => o.s >= 0.86).map((o) => o.d));
    } else if (waited >= 14) {
      for (const o of options) if (o.s >= 0.78) spare.push({ h, d: o.d, s: o.s });
    }
  }
  // 除外: a horse shut out of a full race enters its next choice of the day that still has room
  for (let pass = 0; pass < 2; pass++) {
    for (const d of day) {
      if (d.entries.length <= d.race.maxRunners) continue;
      const kept = admit(d, forced.get(d) ?? null, date, year, rng, c);
      const out = d.entries.filter((h) => !kept.includes(h));
      d.entries = kept;
      d.excluded = (d.excluded ?? 0) + out.length;
      for (const h of out) {
        const alt = alternatives.get(h)?.find((a) => a.entries.length < a.race.maxRunners);
        if (alt) alt.entries.push(h);
      }
    }
  }
  // small fields: horses that found nothing they liked, but have waited, make up the numbers
  spare.sort((a, b) => b.s - a.s);
  const placed = new Set<WorldHorse>();
  for (const x of spare) {
    if (placed.has(x.h) || x.d.entries.length >= Math.min(8, x.d.race.maxRunners)) continue;
    x.d.entries.push(x.h);
    placed.add(x.h);
  }
  // jockeys at each venue of the day: riders go to their own region's meetings
  const venues = [...new Set(races.map((r) => r.venue))];
  const atVenue = new Map<string, WorldJockey[]>(venues.map((v) => [v, []]));
  const activeJ = state.jockeys.filter((j) => j.retiredYear === null);
  for (const j of activeJ) {
    const own = venues.filter((v) => EAST.has(v) === (j.center === 'miho'));
    const pool = own.length && rng.chance(0.85) ? own : venues;
    atVenue.get(pool[Math.floor(rng.next() * pool.length)]!)!.push(j);
  }
  for (const d of day) runRace(state, rng, d, date, year, forced.get(d) ?? null, atVenue.get(d.race.venue)!, c);
}

/**
 * Who gets in when a race has more entries than its field size: the GI's real winner first, then
 * for open races the highest 収得賞金, for the others the longest rested (then a draw).
 */
function admit(d: DayRace, forced: WorldHorse | null, date: string, year: number, rng: RandomGenerator, c: DayCtx): WorldHorse[] {
  const r = d.race;
  const first = d.entries.filter((h) => h === forced || (h.historical && r.g1Code && c.winners.get(`${r.g1Code}-${year}`) === h.name));
  const rest = d.entries.filter((h) => !first.includes(h));
  if (r.class === 'open') rest.sort((a, b) => b.earnings - a.earnings || rng.next() - 0.5);
  else {
    const waited = new Map(rest.map((h) => [h, daysBetween(h.nextReady ?? date, date) + rng.next() * 21]));
    rest.sort((a, b) => waited.get(b)! - waited.get(a)!);
  }
  return [...first, ...rest].slice(0, r.maxRunners);
}

function runRace(state: WorldState, rng: RandomGenerator, d: DayRace, date: string, year: number, forced: WorldHorse | null, riders: WorldJockey[], c: DayCtx): void {
  const r = d.race;
  let field = d.entries;
  if (d.excluded) c.log.oversubscribed++;
  if (field.length > r.maxRunners) field = admit(d, forced, date, year, rng, c);
  const fk = `${r.section}|${r.age}|${r.class}`;
  const fs = (c.log.fields[fk] ??= [0, 0]);
  fs[0]++;
  fs[1] += field.length;
  if (field.length === 0) return;
  c.log.races++;
  c.log.starts += field.length;
  if (field.length < 5) c.log.shortFields++;
  // riders: up to RIDES_PER_DAY each; better riders get more rides and the better horses more often
  let free = riders.filter((j) => (c.ridesToday.get(j) ?? 0) < RIDES_PER_DAY);
  if (free.length < field.length) free = [...free, ...state.jockeys.filter((j) => j.retiredYear === null && !free.includes(j) && (c.ridesToday.get(j) ?? 0) < RIDES_PER_DAY)];
  const pool = free
    .map((j) => ({ j, k: j.level + rng.gaussian(0, 22) }))
    .sort((a, b) => b.k - a.k)
    .slice(0, field.length)
    .map((x) => ({ j: x.j, k: x.j.level + rng.gaussian(0, 18) }))
    .sort((a, b) => b.k - a.k)
    .map((x) => x.j);
  const byForm = [...field].map((h) => ({ h, f: formOn(h, date) + rng.gaussian(0, 8) })).sort((a, b) => b.f - a.f);
  const rider = new Map(byForm.map((x, i) => [x.h, pool[i % pool.length]!]));
  for (const j of rider.values()) c.ridesToday.set(j, (c.ridesToday.get(j) ?? 0) + 1);
  // the quick result model
  const scores = field.map((h) => {
    const j = rider.get(h)!;
    let s = formOn(h, date) * suitability(h, r.surface, r.distance) * (1 + 0.04 * (j.level - 50) / 50);
    if (r.section === 'jump') s = s * 0.6 + h.jump * 0.35;
    s -= h.fatigue * 4;
    if (!r.fillies && h.sex === 'filly') s += 0.6; // fillies' allowance in mixed races
    if (r.weight !== 'age' || r.class !== 'open') s += apprenticeAllowance(j, year) * 0.35 * (r.grade ? 0 : 1);
    return { h, s };
  });
  if (r.weight === 'handicap') {
    const m = scores.reduce((a, x) => a + x.s, 0) / scores.length;
    for (const x of scores) x.s = m + 0.55 * (x.s - m);
  }
  for (const x of scores) x.s += rng.gaussian(0, 3.2);
  scores.sort((a, b) => b.s - a.s);
  if (forced) {
    const i = scores.findIndex((x) => x.h === forced);
    if (i > 0) scores.unshift(...scores.splice(i, 1));
  }
  const order = scores.map((x) => x.h);
  c.onRace?.(r, field, order, rider);
  order.forEach((h, i) => {
    const place = i + 1;
    const j = rider.get(h)!;
    j.rides++;
    if (h.status === 'unraced') {
      h.status = 'active';
      h.debutDate = date;
      c.log.debuts++;
    }
    h.starts++;
    if (r.section === 'flat' || place <= 2) h.earnings += earningsGain(r, place);
    if (place <= 5) h.prizeMoney += Math.round((r.prize[i] ?? 0) / 10);
    if (place === 1) {
      h.wins++;
      j.wins++;
      if (r.section === 'jump') h.jumpWins++;
      if (r.grade) h.gradedWins++;
      if (r.grade === 'G1' || r.grade === 'JG1') h.g1Wins++;
      const t = c.trainers.get(h.trainerId);
      if (t) t.wins++;
    }
    h.lastRun = date;
    h.fatigue = Math.min(1, h.fatigue + 0.25);
    const rest = 21 + Math.round(-Math.log(1 - rng.next()) * (r.class === 'open' ? 24 : 14)) + Math.round(h.fatigue * 10);
    h.nextReady = addDays(date, rest);
    // a career-ending injury now and then
    if (!isProtected(h, year) && rng.chance(0.012)) {
      h.status = 'retired';
      h.retiredYear = year;
      c.log.retired++;
    }
  });
  if (r.grade) {
    c.log.graded.push({
      raceId: r.id,
      date,
      venue: r.venue,
      name: r.name,
      grade: r.grade,
      g1Code: r.notYetG1 ? null : r.g1Code,
      classLabel: r.classLabel,
      surface: r.surface,
      distance: r.distance,
      runners: order.length,
      top: order.slice(0, 3).map((h) => ({ horseId: h.id, horseName: h.name, jockeyId: rider.get(h)!.id, trainerId: h.trainerId, real: !!h.historical })),
      forced: !!forced,
    });
  }
}

function endOfYear(state: WorldState, rng: RandomGenerator, year: number, log: YearLog, ctx: WorldContext): void {
  for (const h of state.horses) {
    h.fatigue = 0;
    if (h.status !== 'active' && h.status !== 'unraced') continue;
    const age = year - h.birthYear;
    let retire = false;
    if (h.status === 'unraced') retire = age >= 3 && !h.historical;
    else if (h.historical) retire = !isProtected(h, year + 1) && (age >= 5 || rng.chance(0.5));
    else {
      const next = formOn(h, `${year + 1}-06-01`) / Math.max(1, h.rating);
      retire = age >= 9 || (age >= 4 && h.g1Wins > 0 && h.sex !== 'gelding' && rng.chance(0.45)) || (age >= 5 && next < 0.9 && rng.chance(0.55)) || (age >= 4 && horseClass(h) === 'win1' && h.rating < 44 && rng.chance(0.45)) || rng.chance(0.06);
      // some move to jump racing instead
      if (!retire && !h.jumper && age >= 3 && h.earnings <= 1000 && h.jump >= 55 && rng.chance(0.22)) h.jumper = true;
    }
    if (!retire) continue;
    h.status = 'retired';
    h.retiredYear = year;
    log.retired++;
  }
  // stud: good colts become sires, many fillies broodmares (fictional parents only breed the next crops)
  for (const h of state.horses) {
    if (h.status !== 'retired' || h.retiredYear !== year) continue;
    if (h.sex === 'colt' && (h.g1Wins > 0 || h.gradedWins >= 3 || (h.gradedWins >= 1 && h.rating >= 72))) {
      h.status = 'stallion';
      log.newStallions++;
      if (!h.historical) state.sires.push({ id: h.id, rating: h.rating, turf: h.turf, dirt: h.dirt, bestDistance: h.bestDistance });
    } else if (h.sex === 'filly' && (h.gradedWins > 0 || rng.chance(h.rating >= 55 ? 0.5 : 0.2))) {
      h.status = 'broodmare';
      if (!h.historical) state.dams.push({ id: h.id, rating: h.rating, turf: h.turf, dirt: h.dirt, bestDistance: h.bestDistance });
    }
  }
  state.sires = state.sires.sort((a, b) => b.rating - a.rating).slice(0, 70);
  if (state.dams.length > 2500) state.dams = state.dams.slice(state.dams.length - 2500);
  for (const h of state.horses) if ((h.status === 'active' || h.status === 'unraced') && year - h.birthYear >= 2) log.classes[horseClass(h)]++;
  // people
  for (const j of state.jockeys) if (j.retiredYear === null) ageJockey(rng, j, year);
  const { newJockeys, newTrainers } = turnOverPeople(rng, year, state.jockeys, state.trainers, new Set(), { jockeys: Math.max(60, state.jockeys.filter((j) => j.retiredYear === null).length), trainers: Math.max(60, state.trainers.filter((t) => t.retiredYear === null).length) });
  state.jockeys.push(...newJockeys);
  state.trainers.push(...newTrainers);
  // horses of retired trainers move to a stable of the same centre
  const activeT = state.trainers.filter((t) => t.retiredYear === null);
  const gone = new Set(state.trainers.filter((t) => t.retiredYear !== null).map((t) => t.id));
  for (const h of state.horses) {
    if (gone.has(h.trainerId) && (h.status === 'active' || h.status === 'unraced')) {
      const same = activeT.filter((t) => t.center === h.center);
      h.trainerId = (same.length ? same : activeT)[Math.floor(rng.next() * (same.length || activeT.length))]!.id;
    }
  }
  // the crop born next spring; horses that left and did nothing of note are only counted
  const used = new Set(state.usedNames);
  state.horses.push(...newWorldHorses(state, rng, year + 1, ctx.history, used));
  state.usedNames = [...used];
  const before = state.horses.length;
  state.horses = state.horses.filter((h) => h.status === 'active' || h.status === 'unraced' || h.historical || h.gradedWins > 0 || h.status === 'stallion');
  state.pruned += before - state.horses.length;
}

/** Runs seasons until `lastYear` (inclusive). */
export function simulateUntil(state: WorldState, ctx: WorldContext, lastYear: number, onYear?: (log: YearLog) => void): void {
  while (state.year <= lastYear) onYear?.(simulateYear(state, ctx));
}

/** Save slot of a world: the two modes never share results. */
export const worldSlot = (mode: WorldMode) => `world-${mode}`;
