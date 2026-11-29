/**
 * The game's riding: the player only chooses 抑える / 馬なり / 追う (Phase 10-E). With `assistPlayer` the jockey
 * steers, times the strokes on the stride and uses the whip in the finish, from its own skills; without it
 * (scripted riders, tests) nothing is added to what the rider sends.
 */
import { describe, expect, it } from 'vitest';
import { NEUTRAL_RIDER_INPUT } from '../../core/Types';
import { RIDING_KEYMAP } from '../../controller/InputMapper';
import { RIDING_CAMERAS } from '../../camera/CameraModes';
import { RaceManager, type RaceEntry } from '../../racing/RaceManager';
import { builtVenue } from '../helpers/jra';
import { fieldEntries } from '../helpers/fixtures';

const course = builtVenue('tokyo').find((b) => b.data.id === 'tokyo-turf-A')!.data;

function ride(assist: boolean, push: number) {
  const entries: RaceEntry[] = fieldEntries();
  entries[8] = { ...entries[8]!, rider: () => ({ ...NEUTRAL_RIDER_INPUT, push }) };
  const rm = new RaceManager({ course, distance: 1600, going: 'good', seed: 'assist', entries, ...(assist ? { assistPlayer: true } : {}) });
  let lanes = 0;
  let maxDev = 0;
  const start = rm.states[8]!.lane;
  for (let t = 0; t < 60 * 120 && !rm.runners[8]!.finished; t++) {
    if (t % 6 === 0) rm.aiStep(0.1);
    rm.simStep(1 / 60);
    maxDev = Math.max(maxDev, Math.abs(rm.states[8]!.lane - start));
    lanes++;
  }
  return { rm, strikes: rm.runners[8]!.ctrl.whip.strikes, maxDev, lanes };
}

describe('riding with three states (Phase 10-E)', () => {
  it('the riding keys are only 追う (↑ W) and 抑える (↓ S); the riding cameras are the jockey\'s eyes and the view behind', () => {
    expect(new Set(Object.values(RIDING_KEYMAP))).toEqual(new Set(['push', 'restrain']));
    expect(Object.keys(RIDING_KEYMAP).sort()).toEqual(['ArrowDown', 'ArrowUp', 'KeyS', 'KeyW']);
    expect([...RIDING_CAMERAS]).toEqual(['rider', 'jockeyPov']);
  });

  it('pushing all the way: the assisted jockey uses the whip in the finish; an unassisted rider that sends only a push does not', () => {
    const on = ride(true, 1);
    const off = ride(false, 1);
    expect(on.strikes).toBeGreaterThan(2);
    expect(on.strikes).toBeLessThan(30);
    expect(off.strikes).toBe(0);
  }, 120_000);

  it('馬なり (no push) gets no whip even when assisted', () => {
    expect(ride(true, 0).strikes).toBe(0);
  }, 120_000);

  it('the assisted jockey steers: the horse leaves its gate lane to find room, an unassisted one that sends no rein stays on its line', () => {
    expect(ride(true, 0.5).maxDev).toBeGreaterThan(ride(false, 0.5).maxDev + 0.3);
  }, 120_000);
});
