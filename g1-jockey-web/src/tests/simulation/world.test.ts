import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { classOf } from '../../world/ClassSystem';
import { g1Winners, historicalRating, historySchema } from '../../world/Historical';
import { ageOn, type WorldHorse } from '../../world/Horses';
import { programSchema, type ProgramRace } from '../../world/Program';
import { createWorld, eligible, simulateYear, worldSlot, type WorldContext, type WorldState } from '../../world/World';

/**
 * Phase 10-C validation (spec §9): the world over whole seasons of the 2026 programme, in a
 * smaller population than the game's (1,200 foals a year instead of 3,600) to keep the suite fast.
 */
const template = programSchema.parse(JSON.parse(readFileSync('public/data/program/2026.json', 'utf8')));
const history = historySchema.parse(JSON.parse(readFileSync('public/data/history/g1.json', 'utf8')));
const SMALL = { cropSize: 1200, jockeys: 60, trainers: 70 };

interface Seen {
  races: number;
  badEntries: string[];
  twiceADay: number;
  shortRest: number;
  overField: number;
  riderTwice: number;
}

function watch(seen: Seen, mode: 'historical' | 'if'): WorldContext['onRace'] {
  const ranOn = new Map<WorldHorse, string>();
  const winners = g1Winners(history);
  return (race: ProgramRace, field, _order, riders) => {
    seen.races++;
    if (field.length > race.maxRunners) seen.overField++;
    if (new Set(riders.values()).size !== field.length) seen.riderTwice++;
    const forcedName = mode === 'historical' && race.g1Code && !race.notYetG1 ? winners.get(`${race.g1Code}-${race.year}`) : undefined;
    for (const h of field) {
      if (h.id.startsWith('visitor-')) continue;
      // entered as their history says: real GI winners are entered in their GI whatever their class
      if (!(h.historical && h.name === forcedName) && !eligible(h, race, race.year)) seen.badEntries.push(`${race.year} ${race.name ?? race.classLabel} ${h.name}`);
      const last = ranOn.get(h);
      if (last === race.date) seen.twiceADay++;
      else if (last && (Date.parse(race.date) - Date.parse(last)) / 86_400_000 < 14 && !h.historical) seen.shortRest++;
      ranOn.set(h, race.date);
    }
  };
}

const fresh = (): Seen => ({ races: 0, badEntries: [], twiceADay: 0, shortRest: 0, overField: 0, riderTwice: 0 });

describe('the racing world (Phase 10-C)', () => {
  let hist: WorldState;
  const seenH = fresh();

  it('historical mode: every GI of 2000–2001 goes to its real winner', () => {
    const ctx: WorldContext = { template, history, onRace: watch(seenH, 'historical') };
    hist = createWorld({ seed: 'test', mode: 'historical', ...SMALL }, ctx);
    expect(hist.year).toBe(2000);
    const winners = g1Winners(history);
    for (let y = 2000; y <= 2001; y++) {
      const log = simulateYear(hist, ctx);
      const g1 = log.graded.filter((g) => g.g1Code);
      expect(g1.length).toBeGreaterThanOrEqual(22);
      for (const g of g1) {
        const real = winners.get(`${g.g1Code}-${y}`);
        if (!real) continue;
        expect(g.top[0]?.horseName, `${y} ${g.name}`).toBe(real);
        expect(g.forced).toBe(true);
      }
    }
    // テイエムオペラオー's 2000: 天皇賞(春), 宝塚記念, 天皇賞(秋), ジャパンカップ, 有馬記念
    const opera = hist.horses.find((h) => h.name === 'テイエムオペラオー')!;
    expect(opera.g1Wins).toBeGreaterThanOrEqual(6);
    expect(opera.coat).toBe('栗毛');
  }, 60_000);

  it('keeps the rules of entry on every race', () => {
    expect(seenH.races).toBeGreaterThan(3 * 3300);
    expect(seenH.overField).toBe(0);
    expect(seenH.twiceADay).toBe(0);
    expect(seenH.shortRest).toBe(0);
    expect(seenH.riderTwice).toBe(0);
    expect(seenH.badEntries.slice(0, 5)).toEqual([]);
  });

  it('fills the fields and keeps the classes in proportion', () => {
    const log = hist.log[hist.log.length - 1]!;
    // (a third of the game's population: some small races draw no field)
    expect(log.races).toBeGreaterThan(2600);
    expect(log.starts / log.races).toBeGreaterThan(9);
    const c = log.classes;
    // a pyramid: more maidens and 1勝 horses than 2勝, more 2勝 than 3勝
    expect(c.win1).toBeGreaterThan(c.win2);
    expect(c.win2).toBeGreaterThan(c.win3);
    expect(c.open).toBeGreaterThan(0);
    expect(log.debuts).toBeGreaterThan(SMALL.cropSize * 0.6);
    expect(log.retired).toBeGreaterThan(SMALL.cropSize * 0.5);
  });

  it('applies 降級 before 2019 only', () => {
    expect(hist.log.every((l) => l.demoted > 0)).toBe(true);
    const ctx: WorldContext = { template, history };
    const later = createWorld({ seed: 'test-2019', mode: 'if', startYear: 2019, ...SMALL }, ctx);
    const l = simulateYear(later, ctx);
    expect(l.year).toBe(2019);
    expect(l.demoted).toBe(0);
  }, 60_000);

  it('retires winless three-year-olds when their maiden races end', () => {
    const y = hist.year - 1;
    const stuck = hist.horses.filter((h) => h.status === 'active' && !h.jumper && !h.historical && y - h.birthYear >= 3 && h.earnings === 0);
    expect(stuck.length).toBe(0);
  });

  it('keeps real and fictional horses apart, with unique names', () => {
    const real = new Set(history.horses.map((h) => h.name));
    const names = new Map<string, number>();
    for (const h of hist.horses) {
      names.set(h.name, (names.get(h.name) ?? 0) + 1);
      if (h.historical) expect(real.has(h.name)).toBe(true);
      else expect(real.has(h.name), h.name).toBe(false);
      expect(h.name.length).toBeLessThanOrEqual(h.historical ? 20 : 9);
    }
    expect([...names].filter(([, n]) => n > 1)).toEqual([]);
    // historical horses carry over only their strength and the facts
    const deep = history.horses.find((h) => h.name === 'ディープインパクト')!;
    expect(historicalRating(deep)).toBeGreaterThan(historicalRating(history.horses.find((h) => h.g1.length === 1 && h.g1[0]!.code === 'yasuda')!));
  });

  it('has fictional jockeys and trainers in both centres, horses in their stable centre', () => {
    for (const people of [hist.jockeys.filter((j) => j.retiredYear === null), hist.trainers.filter((t) => t.retiredYear === null)]) {
      const miho = people.filter((p) => p.center === 'miho').length;
      expect(miho / people.length).toBeGreaterThan(0.35);
      expect(miho / people.length).toBeLessThan(0.65);
    }
    const trainers = new Map(hist.trainers.map((t) => [t.id, t]));
    for (const h of hist.horses.filter((x) => x.status === 'active')) {
      const t = trainers.get(h.trainerId)!;
      expect(t, h.name).toBeDefined();
      expect(t.retiredYear).toBeNull();
      expect(t.center).toBe(h.center);
    }
  });

  it('IF mode: nothing is forced, and the two modes are separate worlds', () => {
    const seen = fresh();
    const ctx: WorldContext = { template, history, onRace: watch(seen, 'if') };
    const w = createWorld({ seed: 'test', mode: 'if', ...SMALL }, ctx);
    const log = simulateYear(w, ctx);
    expect(log.graded.every((g) => !g.forced)).toBe(true);
    const winners = g1Winners(history);
    const same = log.graded.filter((g) => g.g1Code && winners.get(`${g.g1Code}-2000`) === g.top[0]?.horseName).length;
    expect(same).toBeLessThan(log.graded.filter((g) => g.g1Code).length);
    expect(seen.badEntries).toEqual([]);
    expect(worldSlot('if')).not.toBe(worldSlot('historical'));
    expect(w.log).not.toBe(hist.log);
  }, 60_000);

  it('at the game size, fills nearly every race like the real programme', () => {
    const ctx: WorldContext = { template, history };
    const w = createWorld({ seed: 'full', mode: 'if' }, ctx);
    const log = simulateYear(w, ctx);
    expect(log.races).toBeGreaterThan(3400);
    // JRA averages about 14 runners; races of fewer than 5 are rare
    expect(log.starts / log.races).toBeGreaterThan(13.5);
    expect(log.starts / log.races).toBeLessThan(16);
    expect(log.shortFields / log.races).toBeLessThan(0.04);
    // the season's leading rider: a strong but believable year
    expect(log.leaders.jockeys[0]!.wins).toBeGreaterThan(100);
    expect(log.leaders.jockeys[0]!.wins).toBeLessThan(300);
  }, 120_000);

  it('is deterministic for a seed', () => {
    const ctx: WorldContext = { template, history };
    const a = createWorld({ seed: 'same', mode: 'if', cropSize: 600, jockeys: 40, trainers: 40 }, ctx);
    const b = createWorld({ seed: 'same', mode: 'if', cropSize: 600, jockeys: 40, trainers: 40 }, ctx);
    const la = simulateYear(a, ctx);
    const lb = simulateYear(b, ctx);
    expect(la.graded.map((g) => g.top[0]?.horseId)).toEqual(lb.graded.map((g) => g.top[0]?.horseId));
    expect(la.starts).toBe(lb.starts);
  }, 60_000);

  it('grows and ages horses along their growth curve', () => {
    const h = hist.horses.find((x) => x.status === 'active' && !x.historical)!;
    expect(ageOn(h, `${h.birthYear + 3}-07-01`)).toBeCloseTo(3.5, 1);
    expect(classOf(h.starts, h.earnings)).toBeDefined();
  });
});
