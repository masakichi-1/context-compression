// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Feedback, VIBRATION, channelsFor } from '../../ui/feedback';

describe('触覚フィードバック: channels', () => {
  it('auto vibrates where it can and shows + sounds where it cannot', () => {
    expect(channelsFor('auto', true)).toEqual({ vibrate: true, screen: false, sound: false });
    expect(channelsFor('auto', false)).toEqual({ vibrate: false, screen: true, sound: true });
  });
  it('vibrate-only is silent on a device that cannot; screen-only ignores the motor; off is nothing', () => {
    expect(channelsFor('vibrate', false)).toEqual({ vibrate: false, screen: false, sound: false });
    expect(channelsFor('vibrate', true).vibrate).toBe(true);
    expect(channelsFor('screen', true)).toEqual({ vibrate: false, screen: true, sound: true });
    expect(channelsFor('off', true)).toEqual({ vibrate: false, screen: false, sound: false });
  });
});

describe('Feedback.cue', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('vibrates with the cue pattern and rate-limits taps but never a goal', () => {
    const vibrate = vi.fn();
    vi.stubGlobal('navigator', { vibrate });
    const f = new Feedback();
    f.cue('contact', 1000);
    f.cue('tap', 1020); // too soon
    f.cue('goal', 1030); // urgent
    expect(vibrate).toHaveBeenCalledTimes(2);
    expect(vibrate).toHaveBeenNthCalledWith(1, [...VIBRATION.contact]);
    expect(vibrate).toHaveBeenLastCalledWith([...VIBRATION.goal]);
  });
  it('with no vibration API (iPhone) it reports the screen and sound channels and never throws', () => {
    vi.stubGlobal('navigator', {});
    const f = new Feedback();
    let ch = { vibrate: true, screen: false, sound: false };
    expect(() => (ch = f.cue('whip', 500))).not.toThrow();
    expect(ch).toEqual({ vibrate: false, screen: true, sound: true });
    f.mode = 'off';
    expect(f.cue('contact', 900)).toEqual({ vibrate: false, screen: false, sound: false });
  });
});
