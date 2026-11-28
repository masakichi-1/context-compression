import { z } from 'zod';
import type { RunningStyle } from '../horse/HorseAttributes';
import type { GrowthType } from '../career/CareerTypes';
import type { G1Running } from './Program';
import type { Center } from './People';
import type { WorldHorse, WorldSex } from './Horses';

/**
 * Historical horses (Phase 10-C): the real GI / J・GI winners of 2000–2026 from
 * public/data/history/g1.json. Only their strength is carried over: a peak rating from how many
 * and which GI races they won, a growth type from the ages they won at, and surface and distance
 * aptitudes from the races. Name, sex, year of birth and coat are kept as facts; trainers, owners
 * and running styles are not in the data and are assigned in the game.
 */
const g1Win = z.object({
  year: z.number(),
  code: z.string(),
  name: z.string().nullable().optional(),
  date: z.string().nullable().optional(),
  venue: z.string().nullable().optional(),
  surface: z.string().nullable().optional(),
  distance: z.number().nullable().optional(),
  ageAtRace: z.number().optional(),
});
const historyHorse = z.object({
  name: z.string(),
  sex: z.enum(['colt', 'filly', 'gelding']),
  birthYear: z.number(),
  coat: z.string(),
  sire: z.string(),
  dam: z.string(),
  /** Trained abroad: came to Japan for the race only. */
  overseas: z.boolean().optional(),
  nameEn: z.string().optional(),
  g1: z.array(g1Win).min(1),
});
export const historySchema = z.object({
  source: z.string(),
  retrieved: z.string(),
  races: z.array(z.object({ code: z.string(), year: z.number(), winner: z.string().nullable().optional() }).passthrough()),
  horses: z.array(historyHorse),
});
export type HistoryFile = z.infer<typeof historySchema>;
export type HistoryHorse = z.infer<typeof historyHorse>;

/** GI races only open to two-year-olds: winning only these says less about the peak. */
const JUVENILE = new Set(['afs', 'hjf', 'hopeful']);
const JUMP = new Set(['ngj', 'daishogai']);
/** The races of the highest standing (a win adds a little more). */
const TOP = new Set(['jc', 'arima', 'akiten', 'haruten', 'takara', 'derby']);

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * Peak rating of a GI winner: 82 for one GI (79 for a two-year-old GI only), then more for more
 * wins with diminishing returns (4 × ln n), +0.8 for each win in the races of the highest standing
 * (up to +4) and +0.5 for each further season with a GI win (up to +1.5). Jumpers: 66 on the flat.
 */
export function historicalRating(h: HistoryHorse): number {
  const flat = h.g1.filter((g) => !JUMP.has(g.code));
  if (flat.length === 0) return 66; // a jumper: its strength is in jump racing
  const grown = flat.filter((g) => !JUVENILE.has(g.code));
  const base = grown.length === 0 ? 79 : 82;
  const more = 4 * Math.log(flat.length);
  const top = Math.min(4, 0.8 * flat.filter((g) => TOP.has(g.code)).length);
  const seasons = Math.min(1.5, 0.5 * (new Set(flat.map((g) => g.year)).size - 1));
  return Math.round(Math.min(97, base + more + top + seasons) * 10) / 10;
}

export function historicalGrowth(h: HistoryHorse): GrowthType {
  const ages = h.g1.map((g) => g.ageAtRace ?? g.year - h.birthYear);
  const lo = Math.min(...ages);
  const hi = Math.max(...ages);
  if (hi - lo >= 3) return 'sustained';
  if (hi <= 3) return 'early';
  if (lo >= 5) return 'late';
  return 'normal';
}

/** The GI history as the programme's list of runnings (date, venue and course of each year). */
export function g1Runnings(file: HistoryFile): G1Running[] {
  return file.races.map((r) => r as G1Running);
}

/** The winner of each GI running: `${code}-${year}` → historical horse name. */
export function g1Winners(file: HistoryFile): Map<string, string> {
  const m = new Map<string, string>();
  for (const h of file.horses) for (const g of h.g1) m.set(`${g.code}-${g.year}`, h.name);
  return m;
}

/** A historical horse as a world horse (status unraced; its stable chosen by the caller). */
export function historicalHorse(h: HistoryHorse, trainer: { id: string; center: Center }): WorldHorse {
  const won = h.g1;
  const surfaces = new Set(won.filter((g) => !JUMP.has(g.code)).map((g) => g.surface));
  const dists = won.filter((g) => !JUMP.has(g.code) && g.distance).map((g) => g.distance!);
  const mean = dists.length ? dists.reduce((a, b) => a + b, 0) / dists.length : 2400;
  const spread = dists.length ? (Math.max(...dists) - Math.min(...dists)) / 2 : 0;
  const jumper = won.every((g) => JUMP.has(g.code));
  const k = hash(h.name);
  const sprinter = mean <= 1400;
  const styles: RunningStyle[] = sprinter ? ['front', 'stalker', 'stalker'] : mean >= 2400 ? ['stalker', 'midpack', 'closer'] : ['front', 'stalker', 'midpack', 'closer'];
  const turfOnly = surfaces.has('turf') && !surfaces.has('dirt');
  const dirtOnly = surfaces.has('dirt') && !surfaces.has('turf');
  return {
    id: `real-${h.birthYear}-${k.toString(36)}`,
    name: h.name,
    sex: h.sex as WorldSex,
    birthYear: h.birthYear,
    coat: h.coat,
    center: trainer.center,
    trainerId: trainer.id,
    rating: historicalRating(h),
    growth: historicalGrowth(h),
    turf: jumper ? 70 : dirtOnly ? 55 : 96,
    dirt: jumper ? 60 : turfOnly ? 50 : 96,
    jump: jumper || won.some((g) => JUMP.has(g.code)) ? 97 : 40,
    bestDistance: Math.round(mean / 100) * 100,
    distanceRange: Math.round(Math.max(320, spread + 220)),
    style: styles[k % styles.length]!,
    sireId: null,
    damId: null,
    historical: { g1: won.map((g) => ({ year: g.year, code: g.code, surface: g.surface ?? null, distance: g.distance ?? null })), sire: h.sire, dam: h.dam },
    status: 'unraced',
    jumper: false,
    debutDate: null,
    retiredYear: null,
    starts: 0,
    wins: 0,
    earnings: 0,
    prizeMoney: 0,
    gradedWins: 0,
    g1Wins: 0,
    jumpWins: 0,
    lastRun: null,
    nextReady: null,
    fatigue: 0,
  };
}

/** An overseas-trained GI winner visiting for its race (not part of the JRA population). */
export function overseasVisitor(h: HistoryHorse): WorldHorse {
  const w = historicalHorse(h, { id: 'overseas', center: 'miho' });
  return { ...w, id: `visitor-${w.id}`, status: 'active' };
}

/** A stable centre for a historical horse (not in the data): fixed by its name. */
export function historicalCenter(name: string): Center {
  return hash(name) % 2 === 0 ? 'miho' : 'ritto';
}
