import type { FeedbackMode } from '../ui/feedback';

/** Player settings for the riding controls (Phase 10-E), kept on the device. */
export interface ControlSettings {
  /** Degrees of tilt that switch the stance: small = sensitive. */
  tiltAngle: number;
  /** Tilt the other way round: left = 追う, right = 抑える. */
  tiltInvert: boolean;
  /** Start every race with the tilt control on (landscape phones). */
  tiltAuto: boolean;
  /** 触覚フィードバック: screen effect and sound (see ui/feedback.ts). */
  feedback: FeedbackMode;
}

export const DEFAULT_CONTROLS: ControlSettings = { tiltAngle: 14, tiltInvert: false, tiltAuto: false, feedback: 'on' };
export const TILT_ANGLES: { value: number; label: string }[] = [
  { value: 8, label: '敏感（8°）' },
  { value: 14, label: '標準（14°）' },
  { value: 22, label: '鈍い（22°）' },
];
const KEY = 'g1jw.controls';

const clampAngle = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(30, Math.max(5, v)) : DEFAULT_CONTROLS.tiltAngle);

/** The saved mode; older saves (auto / vibrate / screen, or the vibration switch): off stays off, the rest are on. */
function modeOf(raw: Partial<ControlSettings> & { vibration?: boolean }): FeedbackMode {
  if (raw.feedback === 'off' || (raw.feedback === undefined && raw.vibration === false)) return 'off';
  return 'on';
}

/** Reads the saved settings; anything missing or broken falls back to the default. Never throws. */
export function loadControls(): ControlSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<ControlSettings> | null;
    if (!raw || typeof raw !== 'object') return { ...DEFAULT_CONTROLS };
    return { tiltAngle: clampAngle(raw.tiltAngle), tiltInvert: raw.tiltInvert === true, tiltAuto: raw.tiltAuto === true, feedback: modeOf(raw) };
  } catch {
    return { ...DEFAULT_CONTROLS };
  }
}

export function saveControls(c: ControlSettings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(c));
  } catch {
    /* private mode or no storage: the settings last for this visit only */
  }
}
