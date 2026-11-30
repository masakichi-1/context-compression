// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { Feedback, channelsFor } from '../../ui/feedback';

describe('画面と音のフィードバック', () => {
  it('on = screen and sound, off = nothing; there is no vibration channel', () => {
    expect(channelsFor('on')).toEqual({ screen: true, sound: true });
    expect(channelsFor('off')).toEqual({ screen: false, sound: false });
  });
  it('rate-limits taps but never a goal, and never throws without audio', () => {
    const f = new Feedback();
    expect(f.cue('contact', 1000)).toEqual({ screen: true, sound: true });
    expect(f.cue('tap', 1020)).toEqual({ screen: false, sound: false });
    expect(f.cue('goal', 1030)).toEqual({ screen: true, sound: true });
    f.mode = 'off';
    expect(f.cue('contact', 2000)).toEqual({ screen: false, sound: false });
  });
});
