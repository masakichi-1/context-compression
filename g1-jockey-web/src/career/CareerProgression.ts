import type { RandomGenerator } from '../core/RandomGenerator';
import { currentAbilities } from '../horse/HorseDevelopment';
import type { HorseData } from '../horse/HorseEntity';
import type { JockeyData } from '../jockey/JockeyEntity';
import { becomeJumper, generateHorse } from './CareerWorld';
import { WEEKS_PER_YEAR, type CareerHorse, type CareerJockey, type CareerState, type HorseClass } from './CareerTypes';

export const horseAgeYears = (h: CareerHorse, week: number) => (h.ageWeeks0 + week) / WEEKS_PER_YEAR;

/** The horse as it is this week (growth / decline applied). */
export function horseDataAt(h: CareerHorse, week: number): HorseData {
  const age = horseAgeYears(h, week);
  return { ...h.data, age: Math.max(2, Math.floor(age)), abilities: currentAbilities(h.peak, h.growth, age) };
}

/** Overall racing ability this week (for entries, odds-like ordering and background races). */
export function horseRating(h: CareerHorse, week: number): number {
  const a = horseDataAt(h, week).abilities;
  return 0.35 * a.speed + 0.25 * a.endurance + 0.2 * a.burst + 0.1 * a.acceleration + 0.1 * a.power + 6 * (h.condition - 0.5) - 6 * h.fatigue;
}

export const avgSkill = (j: { skills: JockeyData['skills'] }) => Object.values(j.skills).reduce((a, b) => a + b, 0) / 6;

/** Apprentice allowance (減量, kg) by career wins: ▲3 below 30, △2 below 50, ☆1 below 100. */
export function apprenticeAllowance(j: CareerJockey): number {
  if (!j.isPlayer) return 0;
  const w = j.record.wins;
  return w < 30 ? 3 : w < 50 ? 2 : w < 100 ? 1 : 0;
}

/** Reputation (spec §12-2 実績): recent wins, graded and G1 wins, technique. */
export function reputation(j: CareerJockey, week: number): number {
  const recent = j.recentWins.filter((w) => w > week - WEEKS_PER_YEAR).length;
  // a season's wins count up to 80: the leading jockey of a real year wins about two hundred, and an ever-winning rider must not run away from the rest
  // the graded and GI wins count with diminishing returns: a hundred do not make a jockey ten times as sought as ten
  return 0.5 * Math.min(recent, 80) + 4 * Math.sqrt(j.record.gradedWins) + 8 * Math.sqrt(j.record.g1Wins) + 0.8 * (avgSkill(j) - 40);
}

export function asJockeyData(j: CareerJockey): JockeyData {
  return { id: j.id, name: j.name, dataStatus: 'content', skills: { ...j.skills }, ...(j.style ? { style: { ...j.style } } : {}), ...(j.silks ? { silks: { ...j.silks } } : {}) };
}

const NEXT: Record<HorseClass, HorseClass> = { maiden: 'c1', c1: 'c2', c2: 'c3', c3: 'open', open: 'open' };
/** A win moves a horse up one class (未勝利 → 1勝 → 2勝 → 3勝 → オープン). */
export const promote = (c: HorseClass): HorseClass => NEXT[c];

/** Year end: retire old / unsuccessful horses, add a new crop of 3-year-old maidens. */
/** New three-year-olds each year (the maiden pool is fed by the wins of its races). */
export const NEW_HORSES_PER_YEAR = 40;

export function yearEnd(state: CareerState, rng: RandomGenerator, crop = NEW_HORSES_PER_YEAR, retiresWeekly = false): void {
  for (const h of state.horses) {
    if (h.retired || retiresWeekly) continue;
    const age = horseAgeYears(h, state.week);
    if (age >= 7.2 || (age >= 5 && h.horseClass === 'maiden') || (age >= 6.2 && h.record.wins === 0)) h.retired = true;
  }
  const used = new Set(state.horses.map((h) => h.data.name));
  for (let i = 0; i < crop; i++) {
    const h = generateHorse(rng, state.nextHorseSerial++, 'maiden', 3, state.owners, state.trainers.filter((t) => !t.retired), used);
    // ageWeeks0 is measured at career week 0
    h.ageWeeks0 -= state.week;
    state.horses.push(h);
  }
}

/**
 * デビュー: the only way new horses come into the world of a full programme. Two-year-olds make their debut in 新馬戦 from
 * June, and a few three-year-olds in the early months; a horse is added in the week it debuts, unraced. Nothing else
 * replaces the horses that retire.
 */
export const DEBUTS_PER_YEAR = 1800;
/** The weeks of the year (1-based) in which 新馬戦 debuts happen: from June (week 22) to the end of the year, and January to March. */
const DEBUT_WEEKS = [...Array.from({ length: 31 }, (_, i) => 22 + i), ...Array.from({ length: 12 }, (_, i) => 1 + i)];

export function debutHorses(state: CareerState, rng: RandomGenerator, perYear = DEBUTS_PER_YEAR): number {
  const woy = (state.week % WEEKS_PER_YEAR) + 1;
  if (!DEBUT_WEEKS.includes(woy)) return 0;
  const avg = perYear / DEBUT_WEEKS.length;
  const n = Math.max(0, Math.round(rng.gaussian(avg, Math.sqrt(avg))));
  if (n === 0) return 0;
  const used = new Set(state.horses.map((h) => h.data.name));
  for (let i = 0; i < n; i++) {
    // a two-year-old of the summer or autumn, or a three-year-old of the winter
    const ageWeeks = woy >= 22 ? 104 + (woy - 22) + rng.int(0, 4) : 156 + woy + rng.int(0, 4);
    const h = generateHorse(rng, state.nextHorseSerial++, 'maiden', Math.floor(ageWeeks / 52), state.owners, state.trainers.filter((t) => !t.retired), used, 0, 0);
    h.ageWeeks0 = ageWeeks - state.week;
    state.horses.push(h);
  }
  return n;
}

/** A maiden that has not won by this age may no longer run (the 未勝利戦 end in September of the three-year-old year): it retires. */
export const MAIDEN_LIMIT_AGE = 3.75;
const CLASS_BASE: Record<HorseClass, number> = { maiden: 50, c1: 55, c2: 59, c3: 63, open: 67 };

/** Weekly chance that a horse retires, apart from the rules of age and the maiden limit: injury, age, a poor record. */
export function retirementHazard(h: CareerHorse, week: number): number {
  const age = horseAgeYears(h, week);
  let p = 0.0007; // an injury or illness: about 3.5% a year
  if (age >= 5) p += 0.002 * (age - 4); // slows down: more and more likely from five
  const starts = h.record.starts;
  if (starts >= 12 && h.record.wins / starts < 0.05) p += 0.008; // many starts and next to no wins
  if (age >= 4 && horseRating(h, week) < CLASS_BASE[h.horseClass] - 8) p += 0.004; // well below the class it runs in
  return p;
}

/**
 * 引退 over the year, not all at the year end: each week a maiden past the limit age retires (未勝利で期限切れ), any horse
 * of eight or more retires, and the rest by chance (see retirementHazard). Returns how many retired.
 */
export function weeklyRetirements(state: CareerState, rng: RandomGenerator): number {
  let n = 0;
  for (const h of state.horses) {
    if (h.retired) continue;
    const age = horseAgeYears(h, state.week);
    // a jumper runs on to eleven (it starts late); the three-year-old maiden limit is for the flat
    // 転向: a maiden that ran out of time sometimes goes over fences instead of retiring (障害未勝利)
    if (!h.jumper && h.horseClass === 'maiden' && age >= MAIDEN_LIMIT_AGE && h.record.starts >= 4 && rng.chance(0.08)) {
      becomeJumper(h, rng);
      continue;
    }
    const must = h.jumper ? age >= 11 : age >= 8 || (h.horseClass === 'maiden' && age >= MAIDEN_LIMIT_AGE);
    if (must || rng.chance(retirementHazard(h, state.week))) {
      h.retired = true;
      n++;
    }
  }
  return n;
}

/** Takes retired horses nobody refers to out of the save (one that the player rode, or is 主戦 of, stays for the record). */
export function pruneRetired(state: CareerState): void {
  const ridden = new Set(state.history.map((h) => h.horseId));
  state.horses = state.horses.filter((h) => !h.retired || ridden.has(h.data.id) || h.mainJockeyId === state.playerId);
}
