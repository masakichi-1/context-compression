import type { JockeySkills } from './JockeySkills';

export interface JockeyData {
  id: string;
  name: string;
  /** `sample` = development fixture, not game content. */
  dataStatus: 'sample' | 'content';
  skills: JockeySkills;
}
