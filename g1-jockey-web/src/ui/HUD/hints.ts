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
  if (h.composure < 0.45 && h.remaining > 600) return '掛かっています — ↓ / 抑える で穏やかに';
  if (h.blocked && h.remaining < 800) return '進路が塞がれています — ← → で進路を探す';
  if (h.focus < 0.6) return 'ソラを使っています — R / 見せムチ';
  if (Math.abs(h.hang) > 0.12) return h.hang > 0 ? '外にモタれています — ← で修正' : '内にモタれています — → で修正';
  if (h.push > 0.5 && h.rhythmSync < 0.45) return 'リズムが合っていません — 円の点が上に来た瞬間に Space / リズム';
  if (h.remaining < 650 && h.remaining > 150 && h.push < 0.3 && h.handFeel > 0.6) return '仕掛けどころ — ↑ / 追う';
  return null;
}
