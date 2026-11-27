import calendar from '../../../public/data/races/sample-calendar.json';
import { CalendarManager } from '../../career/CalendarManager';
import { CareerManager } from '../../career/CareerManager';
import { AI_JOCKEYS, NISHI, ROOKIE, TOTO } from './fixtures';

export const careerCtx = (seed = 'test') => ({ calendar: new CalendarManager(calendar, seed), courses: [TOTO, NISHI] });
export const newCareer = (seed = 'test') =>
  CareerManager.newCareer({ seed, player: { name: 'テスト騎手', skills: ROOKIE.skills }, aiJockeys: AI_JOCKEYS }, careerCtx(seed));
