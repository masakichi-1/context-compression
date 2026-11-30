import type { RandomGenerator } from '../core/RandomGenerator';
import type { RunnerResult } from '../racing/RaceResult';
import type { CareerHorse, Instruction, Trainer } from './CareerTypes';

/** The trainer's pre-race instruction for a horse (spec §12-3 指示). */
export function instructionFor(h: CareerHorse, rng: RandomGenerator): Instruction {
  if (h.peak.temperament >= 65) return 'settle';
  const style = h.data.aptitudes.runningStyle;
  if (style === 'front' || (style === 'stalker' && rng.chance(0.5))) return 'front';
  if (style === 'closer') return 'closer';
  return 'free';
}

/** Whether the ride followed the instruction; null when it cannot be judged (no race detail). */
export function followedInstruction(instr: Instruction, r: RunnerResult | null, fieldSize: number): boolean | null {
  if (!r) return null;
  const early = r.placeAt[0] ?? r.place;
  switch (instr) {
    case 'front':
      return early <= Math.ceil(fieldSize * 0.4);
    case 'closer':
      return early >= Math.floor(fieldSize * 0.5);
    case 'settle':
      return r.meanKakari < 0.45;
    case 'free':
      return true;
  }
}

/**
 * Trust change with the trainer after a ride (spec §12-3): judged on the ride
 * (evaluation), the result, and whether the instruction was followed —
 * stricter trainers weigh the instruction more.
 */
export function trainerTrustDelta(t: Trainer, place: number, expectedPlace: number, fieldSize: number, evaluation: number | null, followed: boolean | null): number {
  const evalTerm = evaluation === null ? 0 : 0.15 * (evaluation - 55);
  const placeTerm = Math.max(-3, Math.min(4, (expectedPlace - place) * (8 / fieldSize))) + (place === 1 ? 3 : 0);
  const instrTerm = followed === null ? 0 : followed ? 3 + 5 * t.strictness : -(2 + 6 * t.strictness);
  const raw = evalTerm + placeTerm + instrTerm;
  // a mentor is quick to trust and forgiving; a closed stable slow to
  const k = raw > 0 ? (t.style === 'mentor' ? 1.3 : t.style === 'closed' ? 0.7 : 1) : t.style === 'mentor' ? 0.7 : 1;
  return Math.round(raw * k * 10) / 10;
}
