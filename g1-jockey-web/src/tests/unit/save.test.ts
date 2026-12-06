import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { CAREER_VERSION } from '../../career/CareerWorld';
import { MigrationError, migrate } from '../../save/MigrationManager';
import { SaveError, SaveManager } from '../../save/SaveManager';
import { checksum } from '../../save/SaveSchema';
import { careerCtx, newCareer } from '../helpers/career';

const fresh = () => new SaveManager(new IDBFactory());

describe('SaveManager (IndexedDB)', () => {
  it('saves and loads a career unchanged, and lists it', async () => {
    const sm = fresh();
    const cm = newCareer('save');
    for (const o of cm.state.offers) cm.respond(o.raceId, true);
    for (const p of cm.pendingRides()) cm.quickPlayerRace(p.race.id);
    cm.advanceWeek();
    cm.state.pinnedGoals = ['triple-crown'];
    cm.state.goalsDone = [{ id: 'first-graded', week: 1 }];
    cm.state.leadingHistory = [{ season: 0, jockeyId: 'player', name: 'テスト騎手', wins: 3, playerRank: 1, playerWins: 3 }];
    await sm.save('slot1', cm.state);
    const loaded = await sm.load('slot1');
    expect(loaded!.fromBackup).toBe(false);
    expect(loaded!.career).toEqual(JSON.parse(JSON.stringify(cm.state)));
    expect(loaded!.career.pinnedGoals).toEqual(['triple-crown']);
    expect(loaded!.career.leading).toEqual(cm.state.leading);
    expect(loaded!.career.leadingHistory).toHaveLength(1);
    expect(loaded!.career.history[0]!.distance).toBeGreaterThan(0);
    const list = await sm.list();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ slot: 'slot1', week: 1, playerName: 'テスト騎手' });
    expect(await sm.load('nothing')).toBeNull();
  });

  it('keeps the previous save as a backup and falls back to it when the save is corrupted', async () => {
    const sm = fresh();
    const cm = newCareer('backup');
    await sm.save('s', cm.state);
    cm.advanceWeek();
    await sm.save('s', cm.state); // week 1; backup now holds week 0
    const rec = SaveManager.toRecord('s', cm.state);
    await sm.putRaw({ ...rec, career: rec.career.slice(0, 500) }); // truncated write
    const loaded = await sm.load('s');
    expect(loaded!.fromBackup).toBe(true);
    expect(loaded!.problem).toMatch(/checksum/);
    expect(loaded!.career.week).toBe(0);
  });

  it('reports — does not hide — a save that fails validation and has no backup', async () => {
    const sm = fresh();
    const cm = newCareer('bad');
    const broken = { ...cm.state, week: -5 };
    const text = JSON.stringify(broken);
    await sm.putRaw({ ...SaveManager.toRecord('x', cm.state), career: text, checksum: checksum(text) });
    await expect(sm.load('x')).rejects.toThrow(SaveError);
    await expect(sm.save('y', broken as never)).rejects.toThrow(/invalid career/);
  });

  it('a whole simulated season saves and loads unchanged, and the loaded career plays on identically', async () => {
    const sm = fresh();
    const a = newCareer('season');
    for (let w = 0; w < 52; w++) {
      for (const o of a.state.offers) a.respond(o.raceId, true);
      for (const p of a.pendingRides()) a.quickPlayerRace(p.race.id);
      a.advanceWeek();
    }
    await sm.save('season', a.state);
    const loaded = (await sm.load('season'))!.career;
    expect(loaded).toEqual(JSON.parse(JSON.stringify(a.state)));
    const b = new (a.constructor as typeof import('../../career/CareerManager').CareerManager)(loaded, careerCtx('season'));
    for (const cm of [a, b]) {
      for (let w = 0; w < 4; w++) {
        for (const o of cm.state.offers) cm.respond(o.raceId, true);
        for (const p of cm.pendingRides()) cm.quickPlayerRace(p.race.id);
        cm.advanceWeek();
      }
    }
    expect(JSON.parse(JSON.stringify(b.state))).toEqual(JSON.parse(JSON.stringify(a.state)));
  }, 30_000);

  it('deletes a slot and its backup', async () => {
    const sm = fresh();
    const cm = newCareer('del');
    await sm.save('d', cm.state);
    await sm.save('d', cm.state);
    await sm.delete('d');
    expect(await sm.load('d')).toBeNull();
  });
});

describe('MigrationManager', () => {
  it('upgrades a v0 save (no home stable) to the current version and loads it', async () => {
    const cm = newCareer('mig');
    const v0 = JSON.parse(JSON.stringify(cm.state)) as Record<string, unknown>;
    delete v0.version;
    delete v0.homeTrainerId;
    const up = migrate(v0);
    expect(up.version).toBe(CAREER_VERSION);
    expect(up.homeTrainerId).toBe(cm.state.trainers[0]!.id);
    const sm = fresh();
    const text = JSON.stringify(v0);
    await sm.putRaw({ ...SaveManager.toRecord('old', cm.state), version: 0, career: text, checksum: checksum(text) });
    const loaded = await sm.load('old');
    expect(loaded!.career.homeTrainerId).toBe(cm.state.trainers[0]!.id);
  });

  it('loads a save made before 障害 (no jumpers, no jump races, no 飛越 ability) and plays on', async () => {
    const cm = newCareer('prejump');
    const old = JSON.parse(JSON.stringify(cm.state)) as { horses: { jumper?: boolean; data: { abilities: { jumping?: number } }; peak: { jumping?: number } }[]; calendar?: { jump?: boolean }[] };
    for (const h of old.horses) {
      delete h.jumper;
      delete h.data.abilities.jumping;
      delete h.peak.jumping;
    }
    const strip = (x: unknown): void => {
      if (Array.isArray(x)) x.forEach(strip);
      else if (x && typeof x === 'object') {
        delete (x as { jump?: unknown }).jump;
        Object.values(x).forEach(strip);
      }
    };
    strip((old as unknown as { races?: unknown }).races);
    strip(old.calendar);
    const sm = fresh();
    const text = JSON.stringify(old);
    await sm.putRaw({ ...SaveManager.toRecord('old', cm.state), career: text, checksum: checksum(text) });
    const loaded = await sm.load('old');
    expect(loaded!.fromBackup).toBe(false);
    expect(loaded!.career.horses.some((h) => h.jumper)).toBe(false);
    const b = new (cm.constructor as typeof import('../../career/CareerManager').CareerManager)(loaded!.career, careerCtx('prejump'));
    for (let w = 0; w < 8; w++) {
      for (const o of b.state.offers) b.respond(o.raceId, true);
      for (const p of b.pendingRides()) b.quickPlayerRace(p.race.id);
      b.advanceWeek();
    }
    expect(b.state.week).toBe(cm.state.week + 8);
  }, 30_000);

  it('refuses a save from a newer game version', () => {
    expect(() => migrate({ version: CAREER_VERSION + 1 })).toThrow(MigrationError);
  });
});
