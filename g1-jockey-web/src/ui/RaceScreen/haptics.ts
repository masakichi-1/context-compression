/**
 * 振動 (Phase 10-F): the phone buzzes at the things the rider would feel through the saddle: another horse touching, the
 * whip, the gate opening, the goal. Only Android browsers can vibrate (Safari on iPhone has no vibration API): elsewhere
 * nothing happens and nothing breaks.
 */
export interface HapticSnapshot {
  contacts: number;
  whipStrikes: number;
  finished: boolean;
  /** The field has been let out of the gate. */
  started: boolean;
}

/** Patterns in milliseconds (buzz, pause, buzz…). */
export const PATTERNS = {
  contact: [45],
  whip: [18],
  start: [30, 50, 30],
  goal: [90, 50, 200],
} as const;

/** What to buzz for the change from one frame to the next, most important first; null for nothing. */
export function planHaptics(prev: HapticSnapshot, now: HapticSnapshot): readonly number[] | null {
  if (!prev.finished && now.finished) return PATTERNS.goal;
  if (!prev.started && now.started) return PATTERNS.start;
  if (now.contacts > prev.contacts) return PATTERNS.contact;
  if (now.whipStrikes > prev.whipStrikes) return PATTERNS.whip;
  return null;
}

export class Haptics {
  private last = -Infinity;
  private prev: HapticSnapshot | null = null;
  constructor(public enabled: boolean) {}

  static get supported(): boolean {
    return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
  }

  /** Call once per frame with the player's horse; buzzes when something happened (and not more often than every 120 ms). */
  frame(now: HapticSnapshot, nowMs = typeof performance !== 'undefined' ? performance.now() : 0): void {
    const p = this.prev;
    this.prev = now;
    if (!this.enabled || !p || !Haptics.supported) return;
    const plan = planHaptics(p, now);
    if (!plan || nowMs - this.last < 120) return;
    this.last = nowMs;
    try {
      navigator.vibrate([...plan]);
    } catch {
      /* a browser that refuses (no user activation yet): nothing to do */
    }
  }

  stop(): void {
    if (Haptics.supported) navigator.vibrate(0);
  }
}
