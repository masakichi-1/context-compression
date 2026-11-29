import { RandomGenerator } from '../core/RandomGenerator';
import type { HorseAbilities, RunningStyle } from './HorseAttributes';
import type { HorseData, HorseQuirks } from './HorseEntity';

/**
 * 馬の個性 (Phase 10-E): the character a horse has, apart from how strong it is. It shapes the temperament and the
 * quirks the engine already reads (so the same horse is the same every race), the horse's willingness on the day
 * and how the horse likes to be ridden (what the AI jockeys plan around).
 */
export type CharacterId = 'calm' | 'keen' | 'stubborn' | 'lazy' | 'sharp' | 'game' | 'timid' | 'steady';

export interface CharacterInfo {
  id: CharacterId;
  name: string;
  note: string;
  /** Added to 気性 (higher = keener) and 操縦性 (how well the horse answers the hand). */
  temperament: number;
  handling: number;
  /** Added to ソラを使う and ムチ反応. */
  idling: number;
  whipResponse: number;
  /** Added to 根性 (the duel) and 瞬発力 (the response when asked). */
  guts: number;
  /** Willingness on the day: base added to motivation (0..1 scale), and how much it varies race to race. */
  motivation: number;
  motivationSpread: number;
  /** Metres: added to the distance-to-go at which a jockey starts the drive on this horse (+ = earlier). */
  kick: number;
  /** Added to the jockey's intention to force the pace (-1..1 scale ×0.3). */
  pace: number;
  /** Chance weight by running style (front, stalker, midpack, closer). */
  weight: [number, number, number, number];
}

export const CHARACTERS: Record<CharacterId, CharacterInfo> = {
  calm: { id: 'calm', name: '折り合い自在', note: '落ち着いていて、どんな位置でも走れる', temperament: -30, handling: 18, idling: 0, whipResponse: 0, guts: 0, motivation: 0.02, motivationSpread: 0.06, kick: 0, pace: 0, weight: [1, 3, 3, 3] },
  keen: { id: 'keen', name: '気性が激しい', note: '行きたがる。抑えると逆らう', temperament: 38, handling: -18, idling: -20, whipResponse: 8, guts: 5, motivation: 0.08, motivationSpread: 0.14, kick: -40, pace: 0.2, weight: [4, 2, 1, 0.5] },
  stubborn: { id: 'stubborn', name: '頑固', note: 'ハミを取らず、騎手の言うことを聞かない', temperament: 12, handling: -30, idling: 10, whipResponse: -10, guts: 8, motivation: -0.02, motivationSpread: 0.12, kick: 20, pace: 0, weight: [1, 2, 2, 2] },
  lazy: { id: 'lazy', name: 'ズブい', note: '反応が鈍く、追ってから動く。ソラを使う', temperament: -12, handling: 0, idling: 32, whipResponse: -18, guts: -4, motivation: -0.06, motivationSpread: 0.1, kick: 70, pace: -0.2, weight: [0.3, 1, 3, 4] },
  sharp: { id: 'sharp', name: '切れ者', note: '反応が鋭く、追えばすぐ伸びる', temperament: 4, handling: 10, idling: -8, whipResponse: 12, guts: -5, motivation: 0.02, motivationSpread: 0.08, kick: -50, pace: -0.1, weight: [0.5, 2, 3, 3] },
  game: { id: 'game', name: '勝負根性', note: '競り合いに強い。並ばれてから粘る', temperament: 6, handling: 4, idling: -4, whipResponse: 6, guts: 28, motivation: 0.06, motivationSpread: 0.08, kick: 10, pace: 0.1, weight: [2, 3, 2, 2] },
  timid: { id: 'timid', name: '臆病', note: '周りに敏感で、揉まれると嫌がる', temperament: 24, handling: -8, idling: 6, whipResponse: -4, guts: -22, motivation: -0.04, motivationSpread: 0.16, kick: 30, pace: -0.15, weight: [1.5, 1, 2, 2] },
  steady: { id: 'steady', name: '堅実', note: '安定していてムラがない', temperament: -8, handling: 8, idling: -4, whipResponse: -2, guts: 4, motivation: 0.0, motivationSpread: 0.03, kick: 0, pace: 0, weight: [2, 3, 3, 2] },
};

export const CHARACTER_IDS = Object.keys(CHARACTERS) as CharacterId[];
const STYLE_COL: Record<RunningStyle, 0 | 1 | 2 | 3> = { front: 0, stalker: 1, midpack: 2, closer: 3 };

/** A random character (for a new horse): front-runners are more often keen, closers more often lazy. */
export function randomCharacter(rng: RandomGenerator, style: RunningStyle): CharacterId {
  const w = CHARACTER_IDS.map((id) => CHARACTERS[id].weight[STYLE_COL[style]]);
  let x = rng.next() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < w.length; i++) {
    x -= w[i]!;
    if (x <= 0) return CHARACTER_IDS[i]!;
  }
  return 'steady';
}

const c100 = (v: number) => Math.round(Math.min(100, Math.max(0, v)));

/** The 気性 / 操縦性 / 根性 and the quirks of a horse of this character, around a base horse. */
export function shapeByCharacter(
  abilities: HorseAbilities,
  quirks: HorseQuirks,
  id: CharacterId,
): { abilities: HorseAbilities; quirks: HorseQuirks } {
  const c = CHARACTERS[id];
  return {
    abilities: { ...abilities, temperament: c100(abilities.temperament + c.temperament), handling: c100(abilities.handling + c.handling), guts: c100(abilities.guts + c.guts) },
    quirks: { idling: c100(quirks.idling + c.idling), whipResponse: c100(quirks.whipResponse + c.whipResponse) },
  };
}

/**
 * The character of a horse: what the record says, or, for older records without one, a fixed draw from its id (so the
 * same horse always has the same character). The abilities of such a record are taken as they are (not reshaped).
 */
export function characterOf(h: Pick<HorseData, 'id' | 'character' | 'aptitudes'>): CharacterId {
  return h.character ?? randomCharacter(new RandomGenerator(`character:${h.id}`), h.aptitudes.runningStyle);
}

/** The willingness (やる気, 0..1) of a horse on a race day: its character's base and how it varies, drawn once per race. */
export function raceDayMotivation(id: CharacterId, rng: RandomGenerator): number {
  const c = CHARACTERS[id];
  return Math.min(1, Math.max(0, 0.5 + c.motivation + rng.gaussian(0, c.motivationSpread)));
}
