/**
 * The ラップ the race screen shows: the time of the first part of the race, measured over 5 furlongs (1000 m) in races
 * of 1800 m and more and over 3 furlongs (600 m) in shorter ones (the 前半5F / 前半3F of a JRA race report).
 */
export const lapFurlongs = (distance: number): 3 | 5 => (distance >= 1800 ? 5 : 3);

/** One furlong (ハロン) in metres. */
export const FURLONG = 200;

/** Time (s) the runner passed the lap point, from the times it passed each furlong (200 m, 400 m, …); null until then. */
export function lapTime(distance: number, furlongTimes: readonly number[]): number | null {
  return furlongTimes[lapFurlongs(distance) - 1] ?? null;
}
