import { RandomGenerator } from '../core/RandomGenerator';
import type { HorseAbilities, RunningStyle } from './HorseAttributes';
import type { HorseData, HorseQuirks } from './HorseEntity';

/**
 * 馬の個性 (Phase 10-E): the characters a horse has, apart from how strong it is. A horse has one to three of them
 * (a keen horse can also be a game one); together they shape the temperament and the quirks the engine already reads
 * (so the same horse is the same every race), the horse's willingness on the day and how the horse likes to be ridden
 * (what the AI jockeys plan around).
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

/** Characters that cannot go together (a calm horse is not a keen one). */
const CONFLICTS: [CharacterId, CharacterId][] = [
  ['calm', 'keen'],
  ['calm', 'timid'],
  ['keen', 'steady'],
  ['lazy', 'sharp'],
  ['game', 'timid'],
];
const conflicts = (a: CharacterId, b: CharacterId) => CONFLICTS.some(([x, y]) => (x === a && y === b) || (x === b && y === a));

/** Up to this many characters on one horse. */
export const MAX_CHARACTERS = 3;

/**
 * The characters of a new horse: one (55 %), two (35 %) or three (10 %), none of them against another; front-runners
 * are more often keen, closers more often lazy.
 */
export function randomCharacters(rng: RandomGenerator, style: RunningStyle): CharacterId[] {
  const r = rng.next();
  const n = r < 0.55 ? 1 : r < 0.9 ? 2 : 3;
  const out: CharacterId[] = [];
  while (out.length < n) {
    const ids = CHARACTER_IDS.filter((id) => !out.includes(id) && out.every((o) => !conflicts(o, id)));
    if (!ids.length) break;
    const w = ids.map((id) => CHARACTERS[id].weight[STYLE_COL[style]]);
    let x = rng.next() * w.reduce((a, b) => a + b, 0);
    let pick = ids[ids.length - 1]!;
    for (let i = 0; i < ids.length; i++) {
      x -= w[i]!;
      if (x <= 0) {
        pick = ids[i]!;
        break;
      }
    }
    out.push(pick);
  }
  return out;
}

const c100 = (v: number) => Math.round(Math.min(100, Math.max(0, v)));

/** The combined effect of several characters: the pulls add up, a little less than in full (the second and third count 70 %). */
export function characterEffect(ids: readonly CharacterId[]): Omit<CharacterInfo, 'id' | 'name' | 'note' | 'weight'> {
  const sum = { temperament: 0, handling: 0, idling: 0, whipResponse: 0, guts: 0, motivation: 0, motivationSpread: 0, kick: 0, pace: 0 };
  ids.forEach((id, i) => {
    const c = CHARACTERS[id];
    const k = i === 0 ? 1 : 0.7;
    sum.temperament += k * c.temperament;
    sum.handling += k * c.handling;
    sum.idling += k * c.idling;
    sum.whipResponse += k * c.whipResponse;
    sum.guts += k * c.guts;
    sum.motivation += k * c.motivation;
    sum.kick += k * c.kick;
    sum.pace += k * c.pace;
    sum.motivationSpread = Math.max(sum.motivationSpread, c.motivationSpread);
  });
  return sum;
}

/** The names of the characters, for the screens. */
export const characterNames = (ids: readonly CharacterId[]): string => ids.map((id) => CHARACTERS[id].name).join('・');

/** The 気性 / 操縦性 / 根性 and the quirks of a horse with these characters, around a base horse. */
export function shapeByCharacter(
  abilities: HorseAbilities,
  quirks: HorseQuirks,
  ids: readonly CharacterId[],
): { abilities: HorseAbilities; quirks: HorseQuirks } {
  const c = characterEffect(ids);
  return {
    abilities: { ...abilities, temperament: c100(abilities.temperament + c.temperament), handling: c100(abilities.handling + c.handling), guts: c100(abilities.guts + c.guts) },
    quirks: { idling: c100(quirks.idling + c.idling), whipResponse: c100(quirks.whipResponse + c.whipResponse) },
  };
}

/**
 * The characters of a horse: what the record says, or, for older records without any, a fixed draw from its id (so the
 * same horse always has the same ones). The abilities of such a record are taken as they are (not reshaped).
 */
export function charactersOf(h: Pick<HorseData, 'id' | 'characters' | 'aptitudes'>): CharacterId[] {
  return h.characters?.length ? h.characters : randomCharacters(new RandomGenerator(`character:${h.id}`), h.aptitudes.runningStyle);
}

/** The willingness (やる気, 0..1) of a horse on a race day: its characters' base and how it varies, drawn once per race. */
export function raceDayMotivation(ids: readonly CharacterId[], rng: RandomGenerator): number {
  const c = characterEffect(ids);
  return Math.min(1, Math.max(0, 0.5 + c.motivation + rng.gaussian(0, c.motivationSpread)));
}
