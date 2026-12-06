/**
 * Balance of the horse characters (Phase 10-E): the same horse in the same field, with only its character changed
 * (the abilities the character shapes, and the AI jockey riding to it), finishes within a few places whichever
 * character it has: no character is a free win and none is hopeless.
 */
import { describe, expect, it } from 'vitest';
import { CHARACTER_IDS, shapeByCharacter, type CharacterId } from '../../horse/HorseCharacter';
import type { HorseData } from '../../horse/HorseEntity';
import { RaceManager } from '../../racing/RaceManager';
import { AI_JOCKEYS, FIELD, TOTO } from '../helpers/fixtures';

describe('horse characters: balance', () => {
  it('every character places within a few places of the others (same horse, same field)', () => {
    const subjects = [5, 9, 13];
    const mean: Partial<Record<CharacterId, number>> = {};
    for (const id of CHARACTER_IDS) {
      let sum = 0;
      let n = 0;
      for (const idx of subjects) {
        for (const k of [0, 1, 2]) {
          const horses: HorseData[] = FIELD.map((h, i) => {
            if (i !== idx) return h;
            const shaped = shapeByCharacter(h.abilities, h.quirks, [id]);
            return { ...h, characters: [id], abilities: shaped.abilities, quirks: shaped.quirks };
          });
          const r = RaceManager.run({ course: TOTO, distance: 2000, going: 'firm', seed: `cb-${idx}-${k}`, entries: horses.map((horse, i) => ({ horse, jockey: AI_JOCKEYS[i]! })) });
          sum += r.runners.find((x) => x.index === idx)!.place;
          n++;
        }
      }
      mean[id] = sum / n;
    }
    const vals = Object.values(mean) as number[];
    console.log('mean place by character', JSON.stringify(mean));
    expect(Math.max(...vals) - Math.min(...vals)).toBeLessThan(6);
  }, 280_000);
});
