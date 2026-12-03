import { z } from 'zod';
import { silksSchema } from '../jockey/Silks';
import { RandomGenerator } from '../core/RandomGenerator';
import { CHARACTER_IDS, type CharacterId } from '../horse/HorseCharacter';
import { abilitiesFromRating, type RunningStyle } from '../horse/HorseAttributes';
import type { HorseData } from '../horse/HorseEntity';
import type { JockeyData } from '../jockey/JockeyEntity';
import type { CourseData } from '../racing/RaceCourse';

const ability = z.number().min(0).max(100);

export const horseSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  sex: z.enum(['colt', 'filly', 'gelding', 'horse', 'mare']),
  age: z.number().int().min(2).max(12),
  coat: z.string(),
  dataStatus: z.enum(['sample', 'content']),
  rating: ability.optional(),
  abilities: z.object({
    speed: ability,
    acceleration: ability,
    endurance: ability,
    burst: ability,
    power: ability,
    guts: ability,
    handling: ability,
    balance: ability,
    temperament: ability,
    pitchAptitude: ability,
    strideAptitude: ability,
    fatigueResistance: ability,
    jumping: ability.optional(),
  }),
  aptitudes: z.object({
    surface: z.object({ turf: ability, dirt: ability }),
    heavyGoing: ability,
    distance: z
      .object({ min: z.number().positive(), max: z.number().positive() })
      .refine((d) => d.min <= d.max, 'distance.min must be <= distance.max'),
    runningStyle: z.enum(['front', 'stalker', 'midpack', 'closer']),
  }),
  lateralBias: z.number().min(-1).max(1),
  characters: z.array(z.enum(CHARACTER_IDS as [CharacterId, ...CharacterId[]])).min(1).max(3).optional(),
  quirks: z.object({ idling: ability, whipResponse: ability }),
}) satisfies z.ZodType<HorseData>;

export const jockeySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  dataStatus: z.enum(['sample', 'content']),
  skills: z.object({
    restraint: ability,
    pushing: ability,
    whip: ability,
    balance: ability,
    rhythm: ability,
    perception: ability,
  }),
  style: z
    .object({ aggression: ability, railPreference: ability, patience: ability, riskTolerance: ability })
    .optional(),
  silks: silksSchema.optional(),
}) satisfies z.ZodType<JockeyData>;

const segment = z.discriminatedUnion('type', [
  z.object({ type: z.literal('straight'), length: z.number().positive() }),
  z.object({
    type: z.literal('curve'),
    radius: z.number().positive(),
    angleDeg: z.number().positive().max(360),
  }),
  z.object({
    type: z.literal('spiral'),
    length: z.number().positive(),
    fromRadius: z.number().positive().nullable(),
    toRadius: z.number().positive().nullable(),
    offset: z.number().optional(),
  }),
]);

export const courseSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    dataStatus: z.enum(['sample', 'content']),
    surface: z.enum(['turf', 'dirt']),
    direction: z.enum(['left', 'right']),
    width: z.number().min(10).max(60),
    segments: z.array(segment).min(1),
    elevation: z
      .array(z.object({ s: z.number().min(0), h: z.number() }))
      .min(1),
    finishLine: z.number().min(0),
    homeStraightLength: z.number().positive(),
    open: z.boolean().optional(),
    origin: z.object({ x: z.number(), y: z.number(), heading: z.number() }).optional(),
    grass: z.enum(['noshiba', 'yoshiba']).optional(),
    widthRange: z.tuple([z.number().positive(), z.number().positive()]).optional(),
    chutes: z
      .array(
        z.object({
          id: z.string().min(1),
          joinS: z.number().min(0),
          segments: z.array(segment).min(1),
          elevation: z.array(z.object({ s: z.number().min(0), h: z.number() })).min(2).optional(),
          surface: z.enum(['turf', 'dirt']).optional(),
        }),
      )
      .optional(),
    starts: z.array(z.object({ distance: z.number().positive(), chute: z.string().optional() })).optional(),
  }) satisfies z.ZodType<CourseData>;

export class DataValidationError extends Error {
  constructor(
    readonly kind: string,
    readonly issues: string[],
  ) {
    super(`Invalid ${kind} data:\n  ${issues.join('\n  ')}`);
    this.name = 'DataValidationError';
  }
}

function parseWith<T>(schema: z.ZodType<T>, kind: string, raw: unknown): T {
  const result = schema.safeParse(raw);
  if (!result.success) {
    throw new DataValidationError(
      kind,
      result.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`),
    );
  }
  return result.data;
}

/**
 * A horse record may give its ability as one number (`rating`, 0..100) with no `abilities`: the detailed abilities
 * are then derived from the rating, the running style and the best distance (the middle of the distance range).
 * A record that gives `abilities` is read as it is (its rating, if absent, is worked out when asked).
 */
export const parseHorse = (raw: unknown): HorseData => {
  const r = raw as { rating?: unknown; abilities?: unknown; id?: unknown; aptitudes?: { runningStyle?: RunningStyle; distance?: { min?: number; max?: number } } } | null;
  if (r && typeof r === 'object' && r.abilities === undefined && typeof r.rating === 'number' && r.aptitudes) {
    const d = r.aptitudes.distance;
    const best = d?.min && d?.max ? (d.min + d.max) / 2 : 1800;
    const abilities = abilitiesFromRating(r.rating, r.aptitudes.runningStyle ?? 'stalker', best, new RandomGenerator(`rating:${String(r.id)}`));
    return parseWith(horseSchema, 'horse', { ...(raw as object), abilities });
  }
  return parseWith(horseSchema, 'horse', raw);
};
export const parseCourse = (raw: unknown): CourseData => parseWith(courseSchema, 'course', raw);
export const parseJockey = (raw: unknown): JockeyData => parseWith(jockeySchema, 'jockey', raw);
