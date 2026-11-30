import { afterEach, describe, expect, it, vi } from 'vitest';
import { Haptics, planCue, type HapticSnapshot } from '../../ui/RaceScreen/haptics';
import { feedback } from '../../ui/feedback';

const snap = (o: Partial<HapticSnapshot> = {}): HapticSnapshot => ({ contacts: 0, whipStrikes: 0, finished: false, started: true, ...o });

describe('サドルで感じること (Phase 10-F)', () => {
  it('cues a contact, a whip stroke, the start and the goal, and nothing else', () => {
    expect(planCue(snap(), snap())).toBeNull();
    expect(planCue(snap(), snap({ contacts: 1 }))).toBe('contact');
    expect(planCue(snap(), snap({ whipStrikes: 1 }))).toBe('whip');
    expect(planCue(snap({ started: false }), snap({ started: true }))).toBe('start');
    expect(planCue(snap(), snap({ finished: true }))).toBe('goal');
    expect(planCue(snap(), snap({ finished: true, contacts: 1 }))).toBe('goal');
  });

  describe('the device', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
      feedback.mode = 'auto';
    });
    it('frame() hands each event to feedback once', () => {
      const spy = vi.spyOn(feedback, 'cue').mockReturnValue({ vibrate: false, screen: false, sound: false });
      const h = new Haptics();
      h.frame(snap());
      h.frame(snap({ contacts: 1 }));
      h.frame(snap({ contacts: 1 }));
      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy).toHaveBeenCalledWith('contact');
      spy.mockRestore();
    });
  });
});
