import { describe, expect, it } from 'vitest';
import { DIFFICULTY_PRESETS } from '../../config/DifficultyConfig';
import { hintFor, type HintInput } from '../../ui/HUD/hints';

const base: HintInput = { remaining: 1200, composure: 0.8, handFeel: 0.7, push: 0, rhythmSync: 0.6, focus: 1, blocked: false, hang: 0, finished: false };

describe('HUD hints (操作ガイド)', () => {
  it('suggests settling a keen horse, says the jockey is finding a way out, and refocusing', () => {
    expect(hintFor({ ...base, composure: 0.3 })).toMatch(/掛かって/);
    expect(hintFor({ ...base, blocked: true, remaining: 500 })).toMatch(/塞がれ/);
    expect(hintFor({ ...base, focus: 0.4 })).toMatch(/ソラ/);
    // (steering and leaning are the jockey's: no hint asks the rider to correct a hanging horse)
    expect(hintFor({ ...base, hang: 0.2 })).toBeNull();
    expect(hintFor({ ...base, hang: -0.2 })).toBeNull();
  });

  it('points at the kick only late and with a good feel; the rhythm is the jockey\'s', () => {
    expect(hintFor({ ...base, remaining: 500 })).toMatch(/仕掛け/);
    expect(hintFor({ ...base, remaining: 500, handFeel: 0.3 })).toBeNull();
    expect(hintFor({ ...base, remaining: 1500 })).toBeNull();
    expect(hintFor({ ...base, remaining: 400, push: 1, rhythmSync: 0.3 })).toBeNull();
  });

  it('is silent when nothing is wrong or after the line', () => {
    expect(hintFor(base)).toBeNull();
    expect(hintFor({ ...base, composure: 0.2, finished: true })).toBeNull();
  });

  it('difficulty changes what the HUD reveals, not the race', () => {
    expect(DIFFICULTY_PRESETS.beginner.staminaDisplay).toBe('exact');
    expect(DIFFICULTY_PRESETS.standard.staminaDisplay).toBe('coarse');
    expect(DIFFICULTY_PRESETS.expert.staminaDisplay).toBe('hidden');
    expect(DIFFICULTY_PRESETS.expert.showHints).toBe(false);
  });
});
