/** Inputs for the contextual riding guide (spec §13 騎手操作ガイド). */
export interface HintInput {
  remaining: number;
  composure: number;
  handFeel: number;
  push: number;
  rhythmSync: number;
  focus: number;
  blocked: boolean;
  hang: number;
  finished: boolean;
}

/**
 * Suggests what the rider might consider — it never acts for the player.
 * Ordered by urgency; returns null when there is nothing worth saying.
 */
export function hintFor(h: HintInput): string | null {
  if (h.finished) return null;
  if (h.composure < 0.45 && h.remaining > 600) return '掛かっています — 抑える で穏やかに';
  if (h.blocked && h.remaining < 800) return '進路が塞がれています — 騎手が進路を探しています';
  if (h.focus < 0.6) return 'ソラを使っています — 追って気持ちを入れる';
  if (h.remaining < 650 && h.remaining > 150 && h.push < 0.3 && h.handFeel > 0.6) return '仕掛けどころ — 追う';
  return null;
}
