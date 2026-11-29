/**
 * What the 手応え dial shows (Phase 10-E):
 *  - the centre dot: the present 手応え (its colour and word);
 *  - the inner circle: how the horse answers and accelerates (戻りの良さ: the acceleration it has available);
 *  - the outer arc: the reserve and staying power (stamina);
 *  - the wobble of the circle: the horse's temper and how steadily it runs;
 *  - the circle swelling or shrinking: the change of 手応え (it swells as the feel recovers, shrinks as it goes).
 */
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** How unsettled the horse is, 0 (steady) .. 1: 掛かり first, then a horse out of balance, then a hot temper that is not settled. */
export function restlessness(i: { composure: number; balance: number; temperament: number }): number {
  const keen = 1 - clamp01(i.composure);
  return clamp01(0.5 * keen + 0.3 * (1 - clamp01(i.balance)) + 0.2 * clamp01(i.temperament) * (0.4 + 0.6 * keen));
}

/** Wobble of the circle: amplitude as a share of its size (0 = still) and its period (s; quicker when more unsettled). */
export function wobble(restless: number): { amp: number; period: number } {
  const r = clamp01(restless);
  // below a little unrest the circle is still
  const amp = r < 0.08 ? 0 : 0.012 + 0.05 * r;
  return { amp, period: 1.5 - 1.0 * r };
}

/** Smoothed rate of change of 手応え (per second): the old value decays, the new reading is blended in. */
export function trendOf(ema: number, prevFeel: number, feel: number, dt: number): number {
  if (!(dt > 0)) return ema;
  const rate = (feel - prevFeel) / dt;
  const k = Math.min(1, dt / 0.8);
  return ema + (rate - ema) * k;
}

/** The scale of the circle for a trend: 1 when steady, up to 1.14 swelling as the feel recovers, down to 0.86 as it drains. */
export function trendScale(trend: number): number {
  return 1 + 0.14 * Math.tanh(trend / 0.08);
}
