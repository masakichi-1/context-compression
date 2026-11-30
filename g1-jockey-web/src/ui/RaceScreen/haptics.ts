import { feedback, type Cue } from '../feedback';

/**
 * The things the rider would feel through the saddle (a horse touching, the whip, the gate opening, the goal), found
 * by comparing the player's horse from one frame to the next, and handed to `feedback` (which vibrates, or shows and
 * sounds them where the device cannot vibrate).
 */
export interface HapticSnapshot {
  contacts: number;
  whipStrikes: number;
  finished: boolean;
  /** The field has been let out of the gate. */
  started: boolean;
}

/** The cue for the change from one frame to the next, most important first; null for nothing. */
export function planCue(prev: HapticSnapshot, now: HapticSnapshot): Cue | null {
  if (!prev.finished && now.finished) return 'goal';
  if (!prev.started && now.started) return 'start';
  if (now.contacts > prev.contacts) return 'contact';
  if (now.whipStrikes > prev.whipStrikes) return 'whip';
  return null;
}

export class Haptics {
  private prev: HapticSnapshot | null = null;

  /** Call once per frame with the player's horse. */
  frame(now: HapticSnapshot): void {
    const p = this.prev;
    this.prev = now;
    if (!p) return;
    const cue = planCue(p, now);
    if (cue) feedback.cue(cue);
  }

  stop(): void {
    feedback.stop();
  }
}
