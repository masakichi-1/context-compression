import { describe, expect, it } from 'vitest';
import { GAIT_OFFSETS } from '../../graphics/AnimationController';
import { GALLOP_FOOTFALLS, crowdLevel, footfallsBetween, hoofGain } from '../../audio/RaceSounds';

describe('race sound design', () => {
  it('hoofbeats follow the same footfall order as the animation, four per stride', () => {
    expect([...GALLOP_FOOTFALLS].sort()).toEqual(Object.values(GAIT_OFFSETS.gallop).sort());
    let total = 0;
    let prev = 0;
    for (let i = 1; i <= 240; i++) {
      const next = (i / 60) % 1; // 4 strides over 240 frames
      total += footfallsBetween(prev, next);
      prev = next;
    }
    expect(total).toBe(16);
    expect(footfallsBetween(0.95, 0.05)).toBe(1); // wraps across 0
    expect(footfallsBetween(0.3, 0.3)).toBe(0);
  });

  it('the crowd swells through the straight and the hooves get louder with speed', () => {
    expect(crowdLevel(1500, false)).toBeLessThan(crowdLevel(400, false));
    expect(crowdLevel(400, false)).toBeLessThan(crowdLevel(50, false));
    expect(crowdLevel(0, false)).toBeGreaterThan(0.8);
    expect(hoofGain(17)).toBeGreaterThan(hoofGain(5));
    expect(hoofGain(0)).toBe(0);
  });
});
