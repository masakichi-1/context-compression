import { z } from 'zod';
import type { CareerState } from '../career/CareerTypes';
import { horseSchema } from '../data/Validation';
import { silksSchema } from '../jockey/Silks';

const ability = z.number().min(0).max(100);
const skills = z.object({ restraint: ability, pushing: ability, whip: ability, balance: ability, rhythm: ability, perception: ability });
const raceClass = z.enum(['maiden', 'c1', 'c2', 'c3', 'open', 'g3', 'g2', 'g1']);
const record = z.object({ starts: z.number().int().min(0), wins: z.number().int().min(0), places: z.number().int().min(0), earnings: z.number().min(0) });
const jockeyRecord = z.object({
  rides: z.number().int().min(0), wins: z.number().int().min(0), places: z.number().int().min(0),
  gradedWins: z.number().int().min(0), g1Wins: z.number().int().min(0), earnings: z.number().min(0),
});

export const careerStateSchema = z.object({
  version: z.number().int().min(1),
  seed: z.string(),
  week: z.number().int().min(0),
  playerId: z.string(),
  homeTrainerId: z.string(),
  jockeys: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      isPlayer: z.boolean(),
      skills,
      style: z.object({ aggression: ability, railPreference: ability, patience: ability, riskTolerance: ability }).optional(),
      silks: silksSchema.optional(),
      center: z.enum(['miho', 'ritto']).optional(),
      age0: z.number().optional(),
      retired: z.boolean().optional(),
      retiredWeek: z.number().int().optional(),
      record: jockeyRecord,
      recentWins: z.array(z.number().int()),
    }),
  ),
  horses: z.array(
    z.object({
      data: horseSchema,
      peak: horseSchema.shape.abilities,
      growth: z.enum(['early', 'normal', 'late', 'sustained']),
      ageWeeks0: z.number().int(),
      ownerId: z.string(),
      trainerId: z.string(),
      horseClass: z.enum(['maiden', 'c1', 'c2', 'c3', 'open']),
      record,
      fatigue: z.number().min(0).max(1),
      condition: z.number().min(0).max(1),
      mainJockeyId: z.string().nullable(),
      playerRides: z.number().int().min(0),
      retired: z.boolean(),
      fatal: z.boolean().optional(),
      jumper: z.boolean().optional(),
      plan: z
        .object({
          week: z.number().int(),
          restUntil: z.number().int().optional(),
          distance: z.enum(['shorter', 'longer']).optional(),
          graded: z.boolean().optional(),
          tactic: z.enum(['front', 'settle', 'closer', 'free']).optional(),
        })
        .optional(),
    }),
  ),
  trainers: z.array(z.object({ id: z.string(), name: z.string(), strictness: z.number().min(0).max(1), style: z.enum(['mentor', 'winner', 'closed']).optional(), center: z.enum(['miho', 'ritto']).optional(), age0: z.number().optional(), retired: z.boolean().optional(), retiredWeek: z.number().int().optional() })),
  owners: z.array(z.object({ id: z.string(), name: z.string(), policy: z.enum(['loyal', 'results', 'bigName']), crest: z.string().optional() })),
  trust: z.object({ trainers: z.record(z.string(), z.number().min(0).max(100)), owners: z.record(z.string(), z.number().min(0).max(100)) }),
  races: z.array(
    z.object({
      id: z.string(), week: z.number().int(), name: z.string(), raceClass, courseId: z.string(), distance: z.number().positive(),
      going: z.enum(['firm', 'good', 'yielding', 'soft']), horseIds: z.array(z.string()), jockeyIds: z.array(z.string()),
      instructions: z.array(z.enum(['front', 'settle', 'closer', 'free'])), seed: z.string(),
      venueId: z.string().optional(), date: z.string().optional(), label: z.string().optional(), raceNo: z.number().int().optional(), jump: z.boolean().optional(),
    }),
  ),
  offers: z.array(z.object({ raceId: z.string(), horseId: z.string(), status: z.enum(['open', 'accepted', 'declined']) })),
  done: z.array(z.string()),
  history: z.array(
    z.object({
      week: z.number().int(), raceId: z.string(), raceName: z.string(), raceClass, horseId: z.string(), horseName: z.string(),
      place: z.number().int().min(1), fieldSize: z.number().int().min(1), evaluation: z.number().nullable(),
      trainerTrustDelta: z.number(), ownerTrustDelta: z.number(), instructionFollowed: z.boolean().nullable(), auto: z.boolean(),
      distance: z.number().positive().optional(),
    }),
  ),
  achievements: z.array(z.object({ id: z.string(), week: z.number().int() })),
  rivalry: z.record(z.string(), z.object({ score: z.number(), ahead: z.number().int(), behind: z.number().int() })),
  nextHorseSerial: z.number().int().min(1),
  startYear: z.number().int().min(2000).max(2026).optional(),
  pinnedGoals: z.array(z.string()).optional(),
  goalsDone: z.array(z.object({ id: z.string(), week: z.number().int() })).optional(),
  rank: z.number().int().min(0).optional(),
  injured: z.record(z.string(), z.number().int()).optional(),
  accidentLog: z.array(z.object({ week: z.number().int(), raceName: z.string(), horseName: z.string(), jockeyName: z.string(), fatal: z.boolean(), injuryWeeks: z.number().int(), mine: z.boolean() })).optional(),
  staffLog: z.array(z.object({ week: z.number().int(), kind: z.enum(['jockey-retire', 'trainer-retire', 'jockey-debut', 'trainer-debut']), name: z.string(), age: z.number() })).optional(),
  nextStaffSerial: z.number().int().optional(),
  venueChoice: z.record(z.string(), z.string()).optional(),
  suggestions: z.array(z.object({ week: z.number().int(), horseId: z.string(), kind: z.enum(['rest', 'shorter', 'longer', 'graded', 'front', 'settle', 'closer']), accepted: z.boolean() })).optional(),
  suspensions: z.record(z.string(), z.number().int()).optional(),
  leading: z.object({ season: z.number().int(), stats: z.record(z.string(), z.object({ rides: z.number(), wins: z.number(), graded: z.number(), earnings: z.number() })) }).optional(),
  leadingHistory: z.array(z.object({ season: z.number().int(), jockeyId: z.string(), name: z.string(), wins: z.number(), playerRank: z.number().int(), playerWins: z.number() })).optional(),
  knownTrainers: z.array(z.string()).optional(),
  introductions: z.array(z.object({ trainerId: z.string(), week: z.number().int() })).optional(),
}) satisfies z.ZodType<CareerState>;

/** One save slot as stored. */
export interface SaveRecord {
  slot: string;
  /** Format version of `career` (CareerState.version). */
  version: number;
  savedAt: string;
  /** FNV-1a hash of the serialized career, to detect corruption. */
  checksum: string;
  /** Serialized CareerState (JSON, or gzip + base64 when `encoding` says so). */
  career: string;
  /** How `career` is stored: absent = plain JSON. A big world is compressed (a career of thousands of horses is several MB of JSON). */
  encoding?: 'gzip-base64';
  /** Short summary for the load menu. */
  summary: { week: number; wins: number; rides: number; playerName: string };
}

export function checksum(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}
