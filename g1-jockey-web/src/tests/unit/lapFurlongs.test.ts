import { describe, expect, it } from 'vitest';
import { lapFurlongs, lapTime } from '../../racing/LapFurlongs';

describe('ラップ: 5 furlongs from 1800 m, 3 furlongs below', () => {
  it('chooses the furlongs by distance', () => {
    expect(lapFurlongs(1200)).toBe(3);
    expect(lapFurlongs(1600)).toBe(3);
    expect(lapFurlongs(1700)).toBe(3);
    expect(lapFurlongs(1800)).toBe(5);
    expect(lapFurlongs(2400)).toBe(5);
  });
  it('is the time at the 600 m / 1000 m point, and nothing before it', () => {
    const t = [12.5, 24.0, 36.1, 48.3, 60.2, 72.0];
    expect(lapTime(1600, t)).toBe(36.1);
    expect(lapTime(2000, t)).toBe(60.2);
    expect(lapTime(1600, [12.5, 24.0])).toBeNull();
    expect(lapTime(2000, t.slice(0, 4))).toBeNull();
  });
});
