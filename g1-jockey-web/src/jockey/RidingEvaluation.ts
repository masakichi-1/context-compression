import { DEFAULT_PHYSICS_CONFIG } from '../config/PhysicsConfig';
import type { Going } from '../core/Types';
import type { HorseData, HorseRaceDay } from '../horse/HorseEntity';
import type { CourseData } from '../racing/RaceCourse';
import type { RunnerResult } from '../racing/RaceResult';
import type { TelemetrySample } from '../simulation/RaceReplay';
import { RidingPlans, runSolo } from '../simulation/SoloRun';

export type EvaluationKey = 'pace' | 'composure' | 'timing' | 'route' | 'stamina' | 'technique' | 'ability';

export const EVALUATION_LABEL: Record<EvaluationKey, string> = {
  pace: 'ペース判断',
  composure: '折り合い',
  timing: '仕掛け',
  route: '進路選択',
  stamina: 'スタミナ管理',
  technique: '操作精度',
  ability: '能力発揮率',
};

export interface EvaluationItem {
  key: EvaluationKey;
  score: number;
  comment: string;
}

export interface RidingEvaluationResult {
  items: EvaluationItem[];
  overall: number;
  grade: 'S' | 'A' | 'B' | 'C' | 'D';
  /** Best time this horse could run alone on this course (physics only), the yardstick for ability shown. */
  potentialTime: number;
}

const clampScore = (v: number) => Math.round(Math.max(0, Math.min(100, v)));

/** Average speed between two progress points, from telemetry. */
export function segmentSpeed(samples: readonly TelemetrySample[], from: number, to: number): number {
  const a = samples.find((s) => s.progress >= from);
  const b = samples.find((s) => s.progress >= to) ?? samples.at(-1);
  if (!a || !b || b.t <= a.t) return NaN;
  return (b.progress - a.progress) / (b.t - a.t);
}

/** Horse's solo potential: best physics-only time over a small grid of even/kick plans. */
export function potentialTime(horse: HorseData, day: HorseRaceDay | undefined, course: CourseData, distance: number, going: Going): number {
  let best = Infinity;
  for (const cruise of [0.9, 0.93, 0.96]) {
    for (const kick of [250, 500, 800]) {
      const r = runSolo({ horse, course, distance, going, plan: RidingPlans.holdThenKick(cruise, kick), sampleEvery: 1e9, physics: DEFAULT_PHYSICS_CONFIG, ...(day ? { day } : {}) });
      if (r.finished) best = Math.min(best, r.finishTime);
    }
  }
  return best;
}

/**
 * Post-race riding evaluation (spec §14 騎乗評価). Scores how the horse was
 * ridden, not where it finished: the finishing place is not an input.
 */
export function evaluateRide(
  result: RunnerResult,
  samples: readonly TelemetrySample[],
  distance: number,
  potential: number,
  /**
   * The game's riding (抑える / 馬なり / 追う only): the jockey finds the route and times the strokes and the whip, so
   * 進路選択 and 操作精度 say nothing about the player and are left out.
   */
  assisted = false,
): RidingEvaluationResult {
  const items: EvaluationItem[] = [];
  const d = distance;
  const finalStamina = result.finalStamina;

  // 1. Pace: compare first and second half (after the break) — near even is efficient.
  const v1 = segmentSpeed(samples, 200, d / 2);
  const v2 = segmentSpeed(samples, d / 2, d);
  const ratio = v1 / v2;
  const paceScore = clampScore(100 - 450 * Math.max(0, Math.abs(ratio - 1) - 0.01));
  items.push({
    key: 'pace',
    score: paceScore,
    comment: ratio > 1.03 ? '前半が速すぎた。もっと我慢できた' : ratio < 0.97 ? '前半が遅すぎた。位置を取りに行けた' : 'バランスの良いペース配分',
  });

  // 2. Composure: mean 折り合い before the final 600 m.
  const settled = samples.filter((s) => s.progress < d - 600);
  const meanComposure = settled.reduce((a, s) => a + s.composure, 0) / Math.max(1, settled.length);
  items.push({
    key: 'composure',
    score: clampScore(((meanComposure - 0.35) / 0.5) * 100),
    comment: meanComposure > 0.75 ? '道中しっかり折り合った' : meanComposure > 0.55 ? 'まずまず折り合った' : '掛かって消耗した。もっと穏やかに抑えたい',
  });

  // 3. Kick timing: judged by its outcome — faded late (too early) or reserve left (too late).
  const vPrev = segmentSpeed(samples, d - 400, d - 200);
  const vLast = segmentSpeed(samples, d - 200, d);
  const fade = Number.isFinite(vPrev) && Number.isFinite(vLast) ? (vPrev - vLast) / vPrev : 0;
  const kicked = samples.some((s) => s.push > 0.8);
  const timingScore = clampScore(100 - 300 * Math.max(0, finalStamina - 0.1) - 300 * Math.max(0, fade - 0.04) - (kicked ? 0 : 30));
  items.push({
    key: 'timing',
    score: timingScore,
    comment: !kicked ? '最後まで追わなかった' : finalStamina > 0.18 ? '仕掛けが遅く、余力を残した' : fade > 0.07 ? '仕掛けが早く、最後に失速した' : '仕掛けのタイミングは適切',
  });

  if (!assisted) {
    // 4. Route: ground lost and time boxed in during the run home.
    const blockedLate = samples.filter((s) => s.progress >= d - 600 && s.blocked).length;
    const dt = samples.length > 1 ? samples[1]!.t - samples[0]!.t : 0.1;
    const blockedSeconds = blockedLate * dt;
    const routeScore = clampScore(100 - 1.5 * Math.max(0, result.extraDistance - 10) - 12 * blockedSeconds);
    items.push({
      key: 'route',
      score: routeScore,
      comment: blockedSeconds > 1.5 ? '直線で進路が塞がった' : result.extraDistance > 25 ? '外を回って距離をロスした' : '無駄の少ない進路',
    });
  }

  // 5. Stamina management: use it up, but not before the line.
  const emptyEarly = samples.some((s) => s.stamina < 0.01 && s.progress < d - 200);
  const staminaScore = clampScore(100 - 350 * Math.max(0, finalStamina - 0.1) - (emptyEarly ? 35 : 0));
  items.push({
    key: 'stamina',
    score: staminaScore,
    comment: emptyEarly ? 'ゴール前に余力が尽きた' : finalStamina > 0.15 ? '余力を使い切れなかった' : '余力をほぼ使い切った',
  });

  if (!assisted) {
    // 6. Technique: rhythm while pushing, sensible whip use.
    const pushing = samples.filter((s) => s.push > 0.5);
    const sync = pushing.length ? pushing.reduce((a, s) => a + s.rhythmSync, 0) / pushing.length : 0.5;
    const strikes = samples.at(-1)?.whipStrikes ?? 0;
    const techniqueScore = clampScore(((sync - 0.25) / 0.65) * 100 - 3 * Math.max(0, strikes - 12));
    items.push({
      key: 'technique',
      score: techniqueScore,
      comment: strikes > 15 ? 'ムチを使いすぎた' : sync > 0.7 ? '完歩に合った追い' : sync < 0.45 ? '追いのリズムが合っていない' : '追いのリズムはまずまず',
    });
  }

  // 7. Ability shown: race time vs the horse's own solo potential.
  const shown = Number.isFinite(result.time) && Number.isFinite(potential) ? potential / result.time : 0;
  const abilityScore = clampScore(((shown - 0.94) / 0.06) * 100);
  items.push({
    key: 'ability',
    score: abilityScore,
    comment: `能力の ${(shown * 100).toFixed(1)}% を発揮（単走の理論値 ${potential.toFixed(1)} 秒）`,
  });

  const weights: Record<EvaluationKey, number> = { pace: 1, composure: 1.2, timing: 1.2, route: 1, stamina: 1, technique: 0.8, ability: 1.5 };
  const wsum = items.reduce((a, it) => a + weights[it.key], 0);
  const overall = Math.round(items.reduce((a, it) => a + it.score * weights[it.key], 0) / wsum);
  const grade = overall >= 90 ? 'S' : overall >= 80 ? 'A' : overall >= 65 ? 'B' : overall >= 50 ? 'C' : 'D';
  return { items, overall, grade, potentialTime: potential };
}
