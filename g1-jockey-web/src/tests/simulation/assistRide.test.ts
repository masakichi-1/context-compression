/**
 * The game's riding: the player only chooses 抑える / 馬なり / 追う (Phase 10-E). With `assistPlayer` the jockey
 * steers and times the strokes on the stride, from its own skills (the rider uses the whip); without it
 * (scripted riders, tests) nothing is added to what the rider sends.
 */
import { describe, expect, it } from 'vitest';
import { NEUTRAL_RIDER_INPUT } from '../../core/Types';
import { InputMapper, RIDING_KEYMAP } from '../../controller/InputMapper';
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
  it('the riding keys are 追う (↑ W), 抑える (↓ S), the ムチ (Space) and ← → (A D) to move sideways; the riding cameras are the jockey\'s eyes and the view behind', () => {
    expect(new Set(Object.values(RIDING_KEYMAP))).toEqual(new Set(['push', 'restrain', 'whip', 'left', 'right', 'jump']));
    expect(Object.keys(RIDING_KEYMAP).sort()).toEqual(['ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'KeyA', 'KeyD', 'KeyF', 'KeyS', 'KeyW', 'Space']);
    expect([...RIDING_CAMERAS]).toEqual(['rider', 'jockeyPov']);
  });

  it('the jockey never uses the whip by itself: only the strikes the rider sends are struck', () => {
    expect(ride(true, 1).strikes).toBe(0);
    expect(ride(false, 1).strikes).toBe(0);
  }, 120_000);

  it('a whip the rider sends passes through the assisted jockey', () => {
    const entries: RaceEntry[] = fieldEntries();
    let n = 0;
    entries[8] = { ...entries[8]!, rider: () => ({ ...NEUTRAL_RIDER_INPUT, push: 1, whip: ++n % 60 === 0 ? 'left' : null }) };
    const rm = new RaceManager({ course, distance: 1600, going: 'good', seed: 'assist', entries, assistPlayer: true });
    for (let t = 0; t < 60 * 40; t++) {
      if (t % 6 === 0) rm.aiStep(0.1);
      rm.simStep(1 / 60);
    }
    expect(rm.runners[8]!.ctrl.whip.strikes).toBeGreaterThan(5);
  }, 120_000);

  it('← → follow the screen: towards the rail on the rail side, towards the outside on the other', () => {
    const left = new InputMapper(RIDING_KEYMAP); // left-handed course: the rail is on the left
    left.keyDown('ArrowLeft');
    expect(left.sample(1 / 60).rein).toBe(-1);
    left.keyUp('ArrowLeft');
    left.keyDown('ArrowRight');
    expect(left.sample(1 / 60).rein).toBe(1);
    const right = new InputMapper(RIDING_KEYMAP);
    right.railOnLeft = false;
    right.keyDown('ArrowLeft');
    expect(right.sample(1 / 60).rein).toBe(1);
  });

  it('while a side is held the horse goes that way; let go and the jockey finds the way again', () => {
    const run = (rein: number) => {
      const entries: RaceEntry[] = fieldEntries();
      entries[8] = { ...entries[8]!, rider: () => ({ ...NEUTRAL_RIDER_INPUT, push: 0.5, rein }) };
      const rm = new RaceManager({ course, distance: 1600, going: 'good', seed: 'assist', entries, assistPlayer: true });
      const start = rm.states[8]!.lane;
      for (let t = 0; t < 60 * 6; t++) {
        if (t % 6 === 0) rm.aiStep(0.1);
        rm.simStep(1 / 60);
      }
      return rm.states[8]!.lane - start;
    };
    expect(run(1)).toBeGreaterThan(run(0) + 1);
    expect(run(-1)).toBeLessThan(run(0) - 0.5);
  }, 120_000);

  it('one whip button: each press strikes once and the sides alternate', () => {
    const m = new InputMapper(RIDING_KEYMAP);
    const sides: (string | null)[] = [];
    for (let i = 0; i < 4; i++) {
      m.keyDown('Space');
      sides.push(m.sample(1 / 60).whip);
      sides.push(m.sample(1 / 60).whip); // held: no second strike
      m.keyUp('Space');
    }
    expect(sides).toEqual(['right', null, 'left', null, 'right', null, 'left', null]);
  });

  it('馬なり (no push) gets no whip even when assisted', () => {
    expect(ride(true, 0).strikes).toBe(0);
  }, 120_000);

  it('the assisted jockey steers: the horse leaves its gate lane to find room, an unassisted one that sends no rein stays on its line', () => {
    expect(ride(true, 0.5).maxDev).toBeGreaterThan(ride(false, 0.5).maxDev + 0.3);
  }, 120_000);
});
