import type { JockeySilks } from './Silks';
import type { JockeySkills } from './JockeySkills';

export interface JockeyData {
  id: string;
  name: string;
  /** `sample` = development fixture, not game content. */
  dataStatus: 'sample' | 'content';
  skills: JockeySkills;
  /** Riding tendencies used by AI jockeys (0..100). Optional for the player. */
  style?: JockeyStyle;
  /** 勝負服 (Phase 8-3). Optional: without it the renderer uses deterministic defaults from the id. */
  silks?: JockeySilks;
}

export interface JockeyStyle {
  /** 積極性: goes forward, kicks earlier, takes gaps. */
  aggression: number;
  /** 内志向: prefers the rail (内突き) vs going wide (外回し). */
  railPreference: number;
  /** 我慢: waits for a gap rather than switching out. */
  patience: number;
  /** リスク許容: accepts narrow gaps. */
  riskTolerance: number;
}
