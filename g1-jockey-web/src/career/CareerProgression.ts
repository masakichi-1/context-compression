import type { RandomGenerator } from '../core/RandomGenerator';
import { currentAbilities } from '../horse/HorseDevelopment';
import type { HorseData } from '../horse/HorseEntity';
import type { JockeyData } from '../jockey/JockeyEntity';
import { generateHorse } from './CareerWorld';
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
  return 0.5 * Math.min(recent, 80) + 2 * j.record.gradedWins + 5 * j.record.g1Wins + 0.8 * (avgSkill(j) - 40);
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
    const h = generateHorse(rng, state.nextHorseSerial++, 'maiden', 3, state.owners, state.trainers, used);
    // ageWeeks0 is measured at career week 0
    h.ageWeeks0 -= state.week;
    state.horses.push(h);
  }
}

/**
 * Keeps the number of registered horses (登録馬) of a full programme at `cap`: the horses that retired are replaced by new
 * three-year-olds, at most `maxPerWeek` a week.
 */
export function refillWorld(state: CareerState, rng: RandomGenerator, cap: number, maxPerWeek: number): void {
  const alive = state.horses.filter((h) => !h.retired).length;
  const n = Math.min(maxPerWeek, cap - alive);
  if (n <= 0) return;
  const used = new Set(state.horses.map((h) => h.data.name));
  for (let i = 0; i < n; i++) {
    const h = generateHorse(rng, state.nextHorseSerial++, 'maiden', 3, state.owners, state.trainers, used, 0, 8);
    h.ageWeeks0 -= state.week;
    state.horses.push(h);
  }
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
    const must = age >= 8 || (h.horseClass === 'maiden' && age >= MAIDEN_LIMIT_AGE);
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
