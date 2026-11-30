import type { RandomGenerator } from '../core/RandomGenerator';
import { historicalCenter, historicalHorse, type HistoryHorse } from '../world/Historical';
import { toHorseData } from '../world/Horses';
import { WEEKS_PER_YEAR, type CareerHorse, type CareerState } from './CareerTypes';

/**
 * A real GI winner in the career (Phase 10-C): its strength, growth type, aptitudes and coat come
 * from the GI record; its stable and owner are the career's fictional ones.
 */
export function historicalCareerHorse(state: CareerState, h: HistoryHorse, rng: RandomGenerator): CareerHorse {
  const startYear = state.startYear ?? 2026;
  // the horse is added when it first runs: its age is that of the season it runs in, and ageWeeks0 is counted back to career week 0
  const raceYear = startYear + Math.floor(state.week / WEEKS_PER_YEAR);
  const age = Math.max(2, raceYear - h.birthYear);
  const active = state.trainers.filter((t) => !t.retired);
  const trainer = active[Math.floor(rng.next() * active.length)]!;
  const w = historicalHorse(h, { id: trainer.id, center: historicalCenter(h.name) });
  const data = toHorseData(w, `${startYear}-01-01`, true);
  const ai = state.jockeys.filter((j) => !j.isPlayer && !j.retired).sort((a, b) => b.record.wins - a.record.wins);
  return {
    data: { ...data, age },
    peak: { ...data.abilities },
    growth: w.growth,
    ageWeeks0: age * WEEKS_PER_YEAR - state.week,
    ownerId: state.owners[Math.floor(rng.next() * state.owners.length)]!.id,
    trainerId: trainer.id,
    horseClass: 'open',
    record: { starts: 0, wins: 0, places: 0, earnings: 0 },
    fatigue: 0,
    condition: 0.5,
    mainJockeyId: ai[Math.floor(rng.next() * Math.min(4, ai.length))]?.id ?? null,
    playerRides: 0,
    retired: false,
  };
}

/** The career horse for a real winner, added to the career the first time it runs. */
export function ensureHistorical(state: CareerState, h: HistoryHorse, rng: RandomGenerator): CareerHorse {
  let c = state.horses.find((x) => x.data.id.startsWith('real-') && x.data.name === h.name);
  if (!c) {
    c = historicalCareerHorse(state, h, rng);
    state.horses.push(c);
  }
  c.retired = false;
  c.horseClass = 'open';
  return c;
}
