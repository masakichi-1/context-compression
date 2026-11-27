import toto from '../../../public/data/courses/sample-toto-turf.json';
import nishi from '../../../public/data/courses/sample-nishihama-dirt.json';
import horsesRaw from '../../../public/data/horses/sample-horses.json';
import { DEFAULT_PHYSICS_CONFIG } from '../../config/PhysicsConfig';
import type { Going } from '../../core/Types';
import { parseCourse, parseHorse } from '../../data/Validation';
import type { HorseData } from '../../horse/HorseEntity';
import { NORMAL_RACE_DAY } from '../../horse/HorseEntity';
import { HorsePhysics } from '../../physics/HorsePhysics';
import { RaceCourse, type CourseData } from '../../racing/RaceCourse';

export const TOTO: CourseData = parseCourse(toto);
export const NISHI: CourseData = parseCourse(nishi);
export const SAMPLE_HORSES: HorseData[] = (horsesRaw as unknown[]).map(parseHorse);
export const BALANCED = SAMPLE_HORSES.find((h) => h.id === 'sample-balanced')!;
export const SPRINTER = SAMPLE_HORSES.find((h) => h.id === 'sample-sprinter')!;
export const STAYER = SAMPLE_HORSES.find((h) => h.id === 'sample-stayer')!;

export function variant(id: string, d: Partial<HorseData['abilities']>, base: HorseData = BALANCED): HorseData {
  return { ...base, id, name: id, abilities: { ...base.abilities, ...d } };
}

/** Flat straight course for isolating effects. */
export const FLAT_OVAL: CourseData = {
  id: 'test-flat-oval',
  name: 'test flat oval',
  dataStatus: 'sample',
  surface: 'turf',
  direction: 'left',
  width: 30,
  segments: [
    { type: 'straight', length: 1000 },
    { type: 'curve', radius: 150, angleDeg: 180 },
    { type: 'straight', length: 1000 },
    { type: 'curve', radius: 150, angleDeg: 180 },
  ],
  elevation: [{ s: 0, h: 0 }],
  finishLine: 990,
  homeStraightLength: 1000,
};

export function physicsFor(
  horse: HorseData = BALANCED,
  course: CourseData = FLAT_OVAL,
  going: Going = 'firm',
  distance = 2000,
  cfg = DEFAULT_PHYSICS_CONFIG,
) {
  return new HorsePhysics(horse, NORMAL_RACE_DAY, new RaceCourse(course, distance, going), cfg);
}

import jockeysRaw from '../../../public/data/jockeys/sample-jockeys.json';
import { parseJockey } from '../../data/Validation';
import type { JockeyData } from '../../jockey/JockeyEntity';
export const SAMPLE_JOCKEYS: JockeyData[] = (jockeysRaw as unknown[]).map(parseJockey);
export const ROOKIE = SAMPLE_JOCKEYS.find((j) => j.id === 'sample-rookie')!;
export const VETERAN = SAMPLE_JOCKEYS.find((j) => j.id === 'sample-veteran')!;

import fieldRaw from '../../../public/data/horses/sample-field.json';
import aiJockeysRaw from '../../../public/data/jockeys/sample-ai-jockeys.json';
export const FIELD: HorseData[] = (fieldRaw as unknown[]).map(parseHorse);
export const AI_JOCKEYS: JockeyData[] = (aiJockeysRaw as unknown[]).map(parseJockey);
export const fieldEntries = () => FIELD.map((horse, i) => ({ horse, jockey: AI_JOCKEYS[i]! }));
