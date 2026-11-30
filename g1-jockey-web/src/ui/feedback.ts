/**
 * 触覚フィードバック (Phase 10-F): what the game does when a button is pressed or something is felt in the saddle.
 * A phone that can vibrate (Android browsers) buzzes. One that cannot (Safari on iPhone has no vibration API, and so
 * a laptop) gets a screen effect and a short sound instead, so the press is never silent and still.
 */
export type Cue = 'tap' | 'whip' | 'contact' | 'start' | 'goal';
export type FeedbackMode = 'auto' | 'vibrate' | 'screen' | 'off';
export interface Channels {
  vibrate: boolean;
  screen: boolean;
  sound: boolean;
}

export const FEEDBACK_MODES: { value: FeedbackMode; label: string }[] = [
  { value: 'auto', label: '自動（振動できる端末は振動、できない端末は画面と音）' },
  { value: 'vibrate', label: '振動だけ' },
  { value: 'screen', label: '画面と音だけ' },
  { value: 'off', label: 'なし' },
];

/** Which of the three channels a mode uses on this device. */
export function channelsFor(mode: FeedbackMode, canVibrate: boolean): Channels {
  switch (mode) {
    case 'off':
      return { vibrate: false, screen: false, sound: false };
    case 'vibrate':
      return { vibrate: canVibrate, screen: false, sound: false };
    case 'screen':
      return { vibrate: false, screen: true, sound: true };
    case 'auto':
      return canVibrate ? { vibrate: true, screen: false, sound: false } : { vibrate: false, screen: true, sound: true };
  }
}

/** Buzz patterns in milliseconds (buzz, pause, buzz…). */
export const VIBRATION: Record<Cue, readonly number[]> = {
  tap: [8],
  whip: [18],
  contact: [45],
  start: [30, 50, 30],
  goal: [90, 50, 200],
};

/** A short synthesised sound for each cue: [start Hz, end Hz, seconds, gain, noise?]. */
export const SOUND: Record<Cue, { f0: number; f1: number; len: number; gain: number; noise?: boolean }> = {
  tap: { f0: 1500, f1: 900, len: 0.035, gain: 0.05 },
  whip: { f0: 2600, f1: 600, len: 0.07, gain: 0.09, noise: true },
  contact: { f0: 150, f1: 55, len: 0.14, gain: 0.2 },
  start: { f0: 660, f1: 880, len: 0.16, gain: 0.07 },
  goal: { f0: 523, f1: 1046, len: 0.4, gain: 0.08 },
};

export const FEEDBACK_EVENT = 'g1-feedback';

export class Feedback {
  mode: FeedbackMode = 'auto';
  private last = -Infinity;
  private ctx: AudioContext | null = null;

  static get canVibrate(): boolean {
    return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
  }

  /** Do the cue on the channels the mode allows (not more often than every 60 ms, a goal or a start always). */
  cue(c: Cue, nowMs = typeof performance !== 'undefined' ? performance.now() : 0): Channels {
    const ch = channelsFor(this.mode, Feedback.canVibrate);
    const urgent = c === 'goal' || c === 'start';
    if (!urgent && nowMs - this.last < 60) return { vibrate: false, screen: false, sound: false };
    this.last = nowMs;
    if (ch.vibrate) {
      try {
        navigator.vibrate([...VIBRATION[c]]);
      } catch {
        /* refused (no user activation yet): nothing to do */
      }
    }
    if (ch.sound) this.play(c);
    if (ch.screen && typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(FEEDBACK_EVENT, { detail: c }));
    return ch;
  }

  private play(c: Cue): void {
    try {
      const AC = typeof window !== 'undefined' ? (window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext) : undefined;
      if (!AC) return;
      this.ctx ??= new AC();
      const ctx = this.ctx;
      if (ctx.state === 'suspended') void ctx.resume();
      const s = SOUND[c];
      const t0 = ctx.currentTime;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(s.gain, t0);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + s.len);
      gain.connect(ctx.destination);
      if (s.noise) {
        const buf = ctx.createBuffer(1, Math.max(1, Math.floor(ctx.sampleRate * s.len)), ctx.sampleRate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.connect(gain);
        src.start(t0);
      } else {
        const osc = ctx.createOscillator();
        osc.type = c === 'contact' ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(s.f0, t0);
        osc.frequency.exponentialRampToValueAtTime(s.f1, t0 + s.len);
        osc.connect(gain);
        osc.start(t0);
        osc.stop(t0 + s.len + 0.02);
      }
    } catch {
      /* no audio: the screen effect still shows */
    }
  }

  stop(): void {
    if (Feedback.canVibrate) navigator.vibrate(0);
  }
}

/** The one instance the screens share. */
export const feedback = new Feedback();

/**
 * Every button press gives the cue named in its `data-cue` (default: a tap); a button with `data-nofx` gives none.
 * Where the screen channel is on the pressed button flashes too. Call once.
 */
export function installButtonFeedback(): void {
  if (typeof document === 'undefined') return;
  document.addEventListener(
    'pointerdown',
    (e) => {
      const b = (e.target as Element | null)?.closest?.('button, [role="button"], [role="tab"]') as HTMLElement | null;
      if (!b || (b as HTMLButtonElement).disabled || b.dataset.nofx !== undefined) return;
      const ch = feedback.cue((b.dataset.cue as Cue | undefined) ?? 'tap');
      if (ch.screen) {
        b.classList.remove('g1-flash');
        void b.offsetWidth;
        b.classList.add('g1-flash');
        setTimeout(() => b.classList.remove('g1-flash'), 320);
      }
    },
    true,
  );
}
