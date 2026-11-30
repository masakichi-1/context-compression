import { afterEach, describe, expect, it, vi } from 'vitest';
import { Haptics, PATTERNS, planHaptics, type HapticSnapshot } from '../../ui/RaceScreen/haptics';

const snap = (o: Partial<HapticSnapshot> = {}): HapticSnapshot => ({ contacts: 0, whipStrikes: 0, finished: false, started: true, ...o });

describe('振動 (Phase 10-F)', () => {
  it('buzzes for a contact, a whip stroke, the start and the goal, and for nothing else', () => {
    expect(planHaptics(snap(), snap())).toBeNull();
    expect(planHaptics(snap(), snap({ contacts: 1 }))).toBe(PATTERNS.contact);
    expect(planHaptics(snap(), snap({ whipStrikes: 1 }))).toBe(PATTERNS.whip);
    expect(planHaptics(snap({ started: false }), snap({ started: true }))).toBe(PATTERNS.start);
    expect(planHaptics(snap(), snap({ finished: true }))).toBe(PATTERNS.goal);
    // the goal wins over a contact in the same frame
    expect(planHaptics(snap(), snap({ finished: true, contacts: 1 }))).toBe(PATTERNS.goal);
  });

  describe('the device', () => {
    afterEach(() => vi.unstubAllGlobals());
    it('vibrates once per event, not more often than every 120 ms, and never when off or unsupported', () => {
      const vibrate = vi.fn();
      vi.stubGlobal('navigator', { vibrate });
      const h = new Haptics(true);
      h.frame(snap(), 0);
      h.frame(snap({ contacts: 1 }), 1000);
      h.frame(snap({ contacts: 2 }), 1050); // too soon
      h.frame(snap({ contacts: 3 }), 1300);
      expect(vibrate).toHaveBeenCalledTimes(2);
      expect(vibrate).toHaveBeenLastCalledWith([45]);
      const off = new Haptics(false);
      off.frame(snap(), 0);
      off.frame(snap({ contacts: 1 }), 5000);
      expect(vibrate).toHaveBeenCalledTimes(2);
      vi.stubGlobal('navigator', {});
      const none = new Haptics(true);
      none.frame(snap(), 0);
      expect(() => none.frame(snap({ contacts: 1 }), 9000)).not.toThrow();
    });
  });
});
