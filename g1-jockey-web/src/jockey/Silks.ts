import { z } from 'zod';

/**
 * 勝負服 (racing silks): colours and patterns of the body, sleeves and cap.
 * Pure data: the renderer (JockeyModel.ts) turns it into shader uniforms.
 * Stored on jockeys (data files and career saves) as an optional field, so
 * older data without silks keeps loading and gets deterministic defaults.
 */
export const BODY_PATTERNS = ['plain', 'hoops', 'hoop', 'stripes', 'sash', 'cross', 'diamonds', 'chevrons', 'quartered', 'spots', 'braces'] as const;
export const SLEEVE_PATTERNS = ['plain', 'hoops', 'stripes', 'armlets', 'spots', 'diamonds'] as const;
export const CAP_PATTERNS = ['plain', 'hoops', 'quartered', 'spots', 'stripes'] as const;
export type BodyPattern = (typeof BODY_PATTERNS)[number];
export type SleevePattern = (typeof SLEEVE_PATTERNS)[number];
export type CapPattern = (typeof CAP_PATTERNS)[number];

export const PATTERN_LABEL: Record<BodyPattern | SleevePattern | CapPattern, string> = {
  plain: '無地',
  hoops: '横縞',
  hoop: '一本輪',
  stripes: '縦縞',
  sash: 'たすき',
  cross: '十字たすき',
  diamonds: '菱',
  chevrons: '山形',
  quartered: '四つ割',
  spots: '水玉',
  braces: '吊り帯',
  armlets: '袖輪',
};

export interface JockeySilks {
  body: string;
  bodyPattern: BodyPattern;
  bodyPatternColor: string;
  sleeves: string;
  sleevePattern: SleevePattern;
  sleevePatternColor: string;
  cap: string;
  capPattern: CapPattern;
  capPatternColor: string;
}

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'colour must be #rrggbb');
export const silksSchema = z.object({
  body: hex,
  bodyPattern: z.enum(BODY_PATTERNS),
  bodyPatternColor: hex,
  sleeves: hex,
  sleevePattern: z.enum(SLEEVE_PATTERNS),
  sleevePatternColor: hex,
  cap: hex,
  capPattern: z.enum(CAP_PATTERNS),
  capPatternColor: hex,
}) satisfies z.ZodType<JockeySilks>;

/** Strong, distinguishable silk colours (勝負服で使われる色に寄せた原色系). */
export const SILK_COLORS = ['#c8102e', '#003da5', '#ffd100', '#00843d', '#5f259f', '#ff6a13', '#ffffff', '#111111', '#e31c79', '#00a3e0', '#8a1538', '#7c878e', '#f2a900', '#006a4e'];

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h >>> 0;
}

/** Deterministic silks for a jockey without stored silks. */
export function defaultSilks(id: string): JockeySilks {
  let h = hash(id);
  const pick = <T>(a: readonly T[]): T => {
    const v = a[h % a.length]!;
    h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0;
    return v;
  };
  const body = pick(SILK_COLORS);
  let second = pick(SILK_COLORS);
  if (second === body) second = SILK_COLORS[(SILK_COLORS.indexOf(body) + 5) % SILK_COLORS.length]!;
  const bodyPattern = pick(BODY_PATTERNS);
  const sleevePattern = pick(['plain', 'plain', 'hoops', 'armlets', 'stripes', 'spots'] as const);
  const sleevesSame = pick([true, false]);
  return {
    body,
    bodyPattern,
    bodyPatternColor: second,
    sleeves: sleevesSame ? body : second,
    sleevePattern,
    sleevePatternColor: sleevesSame ? second : body,
    cap: pick([body, second]),
    capPattern: pick(['plain', 'plain', 'hoops', 'quartered', 'spots'] as const),
    capPatternColor: pick([second, body, '#ffffff']),
  };
}

export function silksOf(j: { id: string; silks?: JockeySilks | undefined }): JockeySilks {
  return j.silks ?? defaultSilks(j.id);
}
