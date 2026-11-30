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
  return 0.5 * recent + 2 * j.record.gradedWins + 5 * j.record.g1Wins + 0.8 * (avgSkill(j) - 40);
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

export function yearEnd(state: CareerState, rng: RandomGenerator, crop = NEW_HORSES_PER_YEAR): void {
  for (const h of state.horses) {
    if (h.retired) continue;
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

/** Weekly top-up of the maiden pool of a full programme: new three-year-olds arrive as maiden winners move up. */
export function topUpMaidens(state: CareerState, rng: RandomGenerator, target: number): void {
  const have = state.horses.filter((h) => !h.retired && h.horseClass === 'maiden').length;
  if (have >= target) return;
  const used = new Set(state.horses.map((h) => h.data.name));
  for (let i = have; i < target; i++) {
    const h = generateHorse(rng, state.nextHorseSerial++, 'maiden', 3, state.owners, state.trainers, used);
    h.ageWeeks0 -= state.week;
    state.horses.push(h);
  }
}
