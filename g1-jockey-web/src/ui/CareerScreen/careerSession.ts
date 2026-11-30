import { CalendarManager } from '../../career/CalendarManager';
import { CareerManager, type CareerContext } from '../../career/CareerManager';
import { ProgramCalendar } from '../../career/ProgramCalendar';
import { jraVenues } from '../../data/jraStore';
import { historySchema } from '../../world/Historical';
import { programSchema } from '../../world/Program';
import { browserFetchJson, type DataRepository } from '../../data/DataRepository';
import { SaveManager } from '../../save/SaveManager';

export const CAREER_SLOT = 'career';

let saver: SaveManager | null = null;
export function saveManager(): SaveManager {
  saver ??= new SaveManager();
  return saver;
}

/**
 * The career's races: the real programme on the JRA venues (Phase 10-C) for careers with a start
 * season, the sample calendar for careers saved before it.
 */
async function context(repo: DataRepository, seed: string, startYear?: number): Promise<CareerContext> {
  if (!startYear) {
    const calendar = await browserFetchJson(`${import.meta.env.BASE_URL}data/races/sample-calendar.json`);
    return { calendar: new CalendarManager(calendar, seed), courses: repo.courses() };
  }
  const base = import.meta.env.BASE_URL;
  const [template, history, venues] = await Promise.all([
    browserFetchJson(`${base}data/program/2026.json`).then((d) => programSchema.parse(d)),
    browserFetchJson(`${base}data/history/g1.json`).then((d) => historySchema.parse(d)),
    jraVenues(),
  ]);
  const built = await Promise.all(venues.index.venues.map(async (v) => [v.id, await venues.venue(v.id)] as const));
  const refs = new Map(built.map(([id, cs]) => [id, cs.map((c) => ({ key: c.key, variant: c.variant, id: c.data.id, surface: c.data.surface, distances: (c.data.starts ?? []).map((x) => x.distance) }))]));
  return {
    calendar: new ProgramCalendar(template, history, refs, seed, startYear),
    courses: [...repo.courses(), ...built.flatMap(([, cs]) => cs.map((c) => c.data))],
  };
}

export async function startCareer(repo: DataRepository, name: string, startYear?: number, homeTrainerId?: string): Promise<CareerManager> {
  const seed = `c${Date.now().toString(36)}`;
  const rookie = repo.jockey('sample-rookie');
  const ai = repo.jockeys().filter((j) => j.id.startsWith('sample-ai-'));
  const cm = CareerManager.newCareer({ seed, player: { name, skills: rookie.skills }, aiJockeys: ai, ...(startYear ? { startYear } : {}), ...(homeTrainerId ? { homeTrainerId } : {}) }, await context(repo, seed, startYear));
  await saveManager().save(CAREER_SLOT, cm.state);
  return cm;
}

export async function continueCareer(repo: DataRepository): Promise<{ cm: CareerManager; note: string | null } | null> {
  const loaded = await saveManager().load(CAREER_SLOT);
  if (!loaded) return null;
  const cm = new CareerManager(loaded.career, await context(repo, loaded.career.seed, loaded.career.startYear));
  return { cm, note: loaded.fromBackup ? `セーブデータに問題があったため、バックアップから読み込みました（${loaded.problem ?? ''}）` : null };
}

export async function autosave(cm: CareerManager): Promise<string> {
  await saveManager().save(CAREER_SLOT, cm.state);
  const y = cm.state.startYear ? `${cm.state.startYear + Math.floor(cm.state.week / 52)}年` : `第${Math.floor(cm.state.week / 52) + 1}年`;
  return `保存しました（${y} ${(cm.state.week % 52) + 1}週）`;
}
