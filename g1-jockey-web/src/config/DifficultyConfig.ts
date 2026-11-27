/** Difficulty presets (spec §1-2 config). They change what the HUD reveals, not the physics. */
export type Difficulty = 'beginner' | 'standard' | 'expert';

export interface DifficultyConfig {
  difficulty: Difficulty;
  /** How stamina is shown: exact %, a 5-step gauge, or hidden (read the 手応え). */
  staminaDisplay: 'exact' | 'coarse' | 'hidden';
  /** Contextual riding hints in the HUD. */
  showHints: boolean;
  /** Show the stride rhythm dial. */
  showRhythmDial: boolean;
}

export const DIFFICULTY_PRESETS: Record<Difficulty, DifficultyConfig> = {
  beginner: { difficulty: 'beginner', staminaDisplay: 'exact', showHints: true, showRhythmDial: true },
  standard: { difficulty: 'standard', staminaDisplay: 'coarse', showHints: true, showRhythmDial: true },
  expert: { difficulty: 'expert', staminaDisplay: 'hidden', showHints: false, showRhythmDial: false },
};

export const DIFFICULTY_LABEL: Record<Difficulty, string> = { beginner: '入門', standard: '標準', expert: '上級' };
