import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RandomGenerator } from '../../core/RandomGenerator';
import { historicalGrowth, historicalHorse, historicalRating, historySchema } from '../../world/Historical';
import { COAT_SHARE, createCrop, foundationParents, growthFactor, horseName, suitability, toHorseData } from '../../world/Horses';
import { apprenticeAllowance, createPeople } from '../../world/People';

const history = historySchema.parse(JSON.parse(readFileSync('public/data/history/g1.json', 'utf8')));
const real = (name: string) => history.horses.find((h) => h.name === name)!;

describe('GI history (Phase 10-C)', () => {
  it('holds every GI winner of 2000–2026 with the facts only', () => {
    expect(history.races.length).toBeGreaterThanOrEqual(650);
    expect(history.races.every((r) => r.winner)).toBe(true);
    expect(history.horses.length).toBeGreaterThan(400);
    for (const h of history.horses) {
      expect(Object.keys(h).sort()).toEqual(expect.arrayContaining(['birthYear', 'coat', 'dam', 'g1', 'name', 'sex', 'sire']));
      expect(h).not.toHaveProperty('owner');
      expect(COAT_SHARE.map(([c]) => c)).toContain(h.coat);
    }
    expect(real('テイエムオペラオー')).toMatchObject({ birthYear: 1996, coat: '栗毛', sex: 'colt' });
    expect(real('アーモンドアイ')).toMatchObject({ birthYear: 2015, coat: '鹿毛', sex: 'filly' });
    expect(real('ディープインパクト').g1.length).toBe(7);
  });

  it('turns GI records into strength, growth and aptitudes', () => {
    const deep = real('ディープインパクト');
    const one = history.horses.find((h) => h.g1.length === 1 && h.g1[0]!.code === 'takamatsu')!;
    expect(historicalRating(deep)).toBeGreaterThan(historicalRating(one));
    expect(historicalRating(one)).toBeGreaterThanOrEqual(82);
    expect(historicalRating(deep)).toBeLessThanOrEqual(97);
    // the greatest are told apart: no shared ceiling at the top
    const top = history.horses.map(historicalRating).sort((a, b) => b - a).slice(0, 20);
    expect(new Set(top).size).toBeGreaterThanOrEqual(15);
    expect(historicalRating(real('キタサンブラック'))).toBeGreaterThan(historicalRating(real('ドゥラメンテ')));
    const t = { id: 't', center: 'ritto' as const };
    const d = historicalHorse(deep, t);
    expect(d.turf).toBeGreaterThan(d.dirt);
    expect(d.bestDistance).toBeGreaterThanOrEqual(2200);
    expect(historicalHorse(one, t).bestDistance).toBeLessThanOrEqual(1400);
    const feb = history.horses.find((h) => h.g1.every((g) => g.code === 'feb' || g.code === 'jcd'))!;
    expect(historicalHorse(feb, t).dirt).toBeGreaterThan(historicalHorse(feb, t).turf);
    const jumper = real('オジュウチョウサン');
    expect(historicalHorse(jumper, t).jump).toBeGreaterThan(90);
    expect(historicalGrowth(jumper)).toBe('sustained');
    // the 3D race gets its coat colour and name from the record
    const data = toHorseData(d, '2006-12-24');
    expect(data.coat).toBe(deep.coat);
    expect(data.name).toBe('ディープインパクト');
  });
});

describe('fictional horses and people (Phase 10-C)', () => {
  it('generates crops with a stable ability spread and real coat shares', () => {
    const rng = new RandomGenerator('crop-test');
    const used = new Set<string>(history.horses.map((h) => h.name));
    let n = 0;
    const crop = createCrop(rng, {
      birthYear: 2010, size: 4000, sires: foundationParents(rng, 40, 'sire'), dams: foundationParents(rng, 400, 'dam'), sireMean: 80, damMean: 58,
      trainers: [{ id: 'a', center: 'miho', quality: 50 }, { id: 'b', center: 'ritto', quality: 70 }], used, serial: () => n++,
    });
    const r = crop.map((h) => h.rating);
    const mean = r.reduce((a, b) => a + b, 0) / r.length;
    expect(mean).toBeGreaterThan(44);
    expect(mean).toBeLessThan(51);
    // the very best fictional ones reach GI level now and then, but rarely
    const elite = r.filter((x) => x >= 80).length;
    expect(elite).toBeGreaterThan(0);
    expect(elite / r.length).toBeLessThan(0.02);
    const bay = crop.filter((h) => h.coat === '鹿毛').length / crop.length;
    expect(bay).toBeGreaterThan(0.33);
    expect(bay).toBeLessThan(0.43);
    expect(new Set(crop.map((h) => h.name)).size).toBe(crop.length);
    expect(crop.every((h) => h.name.length <= 9 && /^[ァ-ヴー]+$/.test(h.name))).toBe(true);
    expect(crop.every((h) => h.center === (h.trainerId === 'a' ? 'miho' : 'ritto'))).toBe(true);
    expect(horseName(rng, used)).not.toBe('');
  });

  it('ages horses along growth curves', () => {
    expect(growthFactor('early', 3)).toBe(1);
    expect(growthFactor('early', 6)).toBeLessThan(growthFactor('sustained', 6));
    expect(growthFactor('late', 2.5)).toBeLessThan(growthFactor('normal', 2.5));
    expect(growthFactor('late', 5.5)).toBe(1);
    for (const g of ['early', 'normal', 'late', 'sustained'] as const) {
      for (let a = 2; a < 10; a += 0.25) expect(growthFactor(g, a)).toBeLessThanOrEqual(1);
    }
  });

  it('fits races to horses by surface and distance', () => {
    const rng = new RandomGenerator('fit');
    let n = 0;
    const [h] = createCrop(rng, { birthYear: 2010, size: 1, sires: [], dams: [], sireMean: 0, damMean: 0, trainers: [{ id: 'a', center: 'miho', quality: 50 }], used: new Set(), serial: () => n++ });
    const best = suitability(h!, 'turf', h!.bestDistance);
    expect(best).toBeGreaterThan(suitability(h!, 'turf', h!.bestDistance + 1200));
  });

  it('makes fictional jockeys and trainers for 美浦 and 栗東', () => {
    const p = createPeople({ seed: 'p', year: 2000 });
    expect(p.jockeys.length).toBe(130);
    expect(p.trainers.length).toBe(190);
    expect(p.jockeys.filter((j) => j.center === 'miho').length).toBe(65);
    expect(p.trainers.filter((t) => t.center === 'ritto').length).toBe(95);
    expect(new Set([...p.jockeys, ...p.trainers].map((x) => x.name)).size).toBe(320);
    const rookie = { ...p.jockeys[0]!, debutYear: 2000, wins: 10 };
    expect(apprenticeAllowance(rookie, 2000)).toBe(3);
    expect(apprenticeAllowance({ ...rookie, wins: 120 }, 2001)).toBe(0);
    expect(apprenticeAllowance(rookie, 2006)).toBe(0);
  });
});
