import { CalendarManager } from '../../career/CalendarManager';
import { CareerManager } from '../../career/CareerManager';
import { browserFetchJson, type DataRepository } from '../../data/DataRepository';
import { SaveManager } from '../../save/SaveManager';

export const CAREER_SLOT = 'career';

let saver: SaveManager | null = null;
export function saveManager(): SaveManager {
  saver ??= new SaveManager();
  return saver;
}

async function context(repo: DataRepository, seed: string) {
  const calendar = await browserFetchJson(`${import.meta.env.BASE_URL}data/races/sample-calendar.json`);
  return { calendar: new CalendarManager(calendar, seed), courses: repo.courses() };
}

export async function startCareer(repo: DataRepository, name: string): Promise<CareerManager> {
  const seed = `c${Date.now().toString(36)}`;
  const rookie = repo.jockey('sample-rookie');
  const ai = repo.jockeys().filter((j) => j.id.startsWith('sample-ai-'));
  const cm = CareerManager.newCareer({ seed, player: { name, skills: rookie.skills }, aiJockeys: ai }, await context(repo, seed));
  await saveManager().save(CAREER_SLOT, cm.state);
  return cm;
}

export async function continueCareer(repo: DataRepository): Promise<{ cm: CareerManager; note: string | null } | null> {
  const loaded = await saveManager().load(CAREER_SLOT);
  if (!loaded) return null;
  const cm = new CareerManager(loaded.career, await context(repo, loaded.career.seed));
  return { cm, note: loaded.fromBackup ? `セーブデータに問題があったため、バックアップから読み込みました（${loaded.problem ?? ''}）` : null };
}

export async function autosave(cm: CareerManager): Promise<string> {
  await saveManager().save(CAREER_SLOT, cm.state);
  return `保存しました（第${Math.floor(cm.state.week / 52) + 1}年 ${(cm.state.week % 52) + 1}週）`;
}
