/// <reference lib="webworker" />
import { historySchema, type HistoryFile } from './Historical';
import { programSchema, type ProgramFile } from './Program';
import { createWorld, simulateYear, type WorldMode, type WorldState, type YearLog } from './World';
import { WorldStore } from './WorldStore';

/**
 * The world simulation off the main thread (Phase 10-C): the worker owns the world, runs seasons
 * and saves it; the screen gets the yearly logs with the names it needs.
 */
export type WorldCommand =
  | { type: 'create'; mode: WorldMode; seed: string }
  | { type: 'load'; mode: WorldMode }
  | { type: 'run'; years: number; until?: number };
export type WorldRequest = WorldCommand & {
  /** Absolute URL of the data folder (a relative base would resolve against the worker's own URL). */
  dataUrl: string;
};

export interface Person {
  name: string;
  center: 'miho' | 'ritto';
}

export interface WorldView {
  mode: WorldMode;
  seed: string;
  /** The next season to run. */
  year: number;
  logs: YearLog[];
  people: Record<string, Person>;
  horses: number;
}

export type WorldResponse =
  | { type: 'progress'; text: string }
  | { type: 'view'; view: WorldView; saved: boolean }
  | { type: 'none' }
  | { type: 'error'; message: string };

const LAST_YEAR = 2026;
let world: WorldState | null = null;
let ctx: { template: ProgramFile; history: HistoryFile } | null = null;
const store = new WorldStore();
const post = (m: WorldResponse) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(m);

async function data(base: string) {
  if (!ctx) {
    const get = async (path: string) => {
      const r = await fetch(new URL(path, base));
      if (!r.ok) throw new Error(`${path}: ${r.status}`);
      return r.json() as Promise<unknown>;
    };
    const [t, h] = await Promise.all([get('program/2026.json'), get('history/g1.json')]);
    ctx = { template: programSchema.parse(t), history: historySchema.parse(h) };
  }
  return ctx;
}

function view(w: WorldState): WorldView {
  const people: Record<string, Person> = {};
  for (const j of w.jockeys) people[j.id] = { name: j.name, center: j.center };
  for (const t of w.trainers) people[t.id] = { name: t.name, center: t.center };
  return { mode: w.mode, seed: w.seed, year: w.year, logs: w.log, people, horses: w.horses.filter((h) => h.status === 'active').length };
}

self.onmessage = async (e: MessageEvent<WorldRequest>) => {
  const m = e.data;
  try {
    const c = await data(m.dataUrl);
    if (m.type === 'create') {
      post({ type: 'progress', text: '世界を作っています（2000 年の前の 2 年を走らせて、クラスをならしています）…' });
      world = createWorld({ seed: m.seed, mode: m.mode }, c);
      await store.save(world);
      post({ type: 'view', view: view(world), saved: true });
    } else if (m.type === 'load') {
      world = await store.load(m.mode);
      post(world ? { type: 'view', view: view(world), saved: true } : { type: 'none' });
    } else if (m.type === 'run') {
      if (!world) throw new Error('世界がありません');
      const until = Math.min(LAST_YEAR, m.until ?? world.year + m.years - 1);
      while (world.year <= until) {
        post({ type: 'progress', text: `${world.year}年を走らせています…（約 2 秒／年）` });
        simulateYear(world, c);
        post({ type: 'view', view: view(world), saved: false });
      }
      await store.save(world);
      post({ type: 'view', view: view(world), saved: true });
    }
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
