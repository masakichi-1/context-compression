import type { RaceClass } from '../career/CareerTypes';
import type { RidingEvaluationResult } from './RidingEvaluation';
import type { JockeySkills } from './JockeySkills';

/**
 * Skill growth from experience (spec §0-9, §12): every ride teaches a little,
 * more in big races and more in what the ride was good at. Diminishing returns
 * near 100. Returns the new skills (input is not modified).
 */
export function gainExperience(skills: JockeySkills, raceClass: RaceClass, ev: RidingEvaluationResult | null, scale = 1): JockeySkills {
  const base = raceClass === 'g1' ? 1.8 : raceClass === 'g2' || raceClass === 'g3' ? 1.4 : 1;
  const score = (k: string) => (ev ? ev.items.find((i) => i.key === k)?.score ?? 50 : 35);
  const f = (s: number) => scale * base * 0.6 * (0.4 + s / 100);
  const xp: JockeySkills = {
    restraint: f(score('composure')),
    pushing: f(score('technique')),
    whip: 0.6 * f(score('technique')),
    balance: 0.5 * f((score('route') + score('pace')) / 2),
    rhythm: f(score('technique')),
    perception: f((score('route') + score('pace') + score('timing')) / 3),
  };
  const out = { ...skills };
  for (const k of Object.keys(xp) as (keyof JockeySkills)[]) {
    out[k] = Math.min(100, Math.round((skills[k] + xp[k] * ((100 - skills[k]) / 100)) * 100) / 100);
  }
  return out;
}
