import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ageConditionLabel,
  classLabel,
  classOf,
  demotedEarnings,
  earningsGain,
  eligibleForClass,
  eraOf,
  horseAgeLabel,
  summerStart,
  type ClassKey,
} from '../../world/ClassSystem';
import { g1CodeOf, programFor, programSchema, raceDays, shiftDate, weekShift, type G1Running } from '../../world/Program';

const TEMPLATE = programSchema.parse(JSON.parse(readFileSync('public/data/program/2026.json', 'utf8')));
const weekday = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();

describe('class system by era (Phase 10-C)', () => {
  it('names classes as the programme of the time printed them', () => {
    expect(classLabel('win1', '2018-12-28')).toBe('500万円以下');
    expect(classLabel('win3', '2019-06-01')).toBe('1600万円以下');
    expect(classLabel('win1', '2019-06-08')).toBe('1勝クラス（500万円以下）');
    expect(classLabel('win2', '2020-12-27')).toBe('2勝クラス（1000万円以下）');
    expect(classLabel('win3', '2021-01-05')).toBe('3勝クラス');
    expect(classLabel('maiden', '2010-05-01')).toBe('未勝利');
    expect(classLabel('open', '2020-01-05')).toBe('オープン');
    expect(eraOf('2005-01-01')).toBe('old');
    expect(eraOf('2020-03-01')).toBe('transition');
    expect(eraOf('2026-03-01')).toBe('new');
  });

  it('prints 2000 ages the old way (数え年)', () => {
    expect(ageConditionLabel('3', 2000)).toBe('4歳');
    expect(ageConditionLabel('3+', 2000)).toBe('4歳以上');
    expect(ageConditionLabel('3', 2001)).toBe('3歳');
    expect(ageConditionLabel('4+', 2026)).toBe('4歳以上');
    // テイエムオペラオー, born 1996: 5歳 in 2000, 5歳 again in 2001 (the count changed)
    expect(horseAgeLabel(1996, 2000)).toBe('5歳');
    expect(horseAgeLabel(1996, 2001)).toBe('5歳');
  });

  it('places a horse by its 収得賞金', () => {
    expect(classOf(0, 0)).toBe('newcomer');
    expect(classOf(3, 0)).toBe('maiden');
    expect(classOf(3, 400)).toBe('win1');
    expect(classOf(3, 500)).toBe('win1');
    expect(classOf(5, 900)).toBe('win2');
    expect(classOf(5, 1500)).toBe('win3');
    expect(classOf(5, 1600)).toBe('win3');
    expect(classOf(5, 2400)).toBe('open');
  });

  it('adds 収得賞金 as the 2026 programme rules say', () => {
    const flat = (cls: ClassKey, age = '3+', grade: string | null = null, prize = [0, 0, 0, 0, 0]) =>
      ({ section: 'flat' as const, age, class: cls, grade, special: false, prize });
    expect(earningsGain(flat('maiden', '2'), 1)).toBe(400);
    expect(earningsGain(flat('win1'), 1)).toBe(500);
    expect(earningsGain(flat('win2'), 1)).toBe(600);
    expect(earningsGain(flat('win3'), 1)).toBe(900);
    expect(earningsGain(flat('open', '2', 'L'), 1)).toBe(800);
    expect(earningsGain(flat('open', '3'), 1)).toBe(1000);
    expect(earningsGain(flat('open', '4+', 'L'), 1)).toBe(1400);
    expect(earningsGain(flat('win1'), 2)).toBe(0);
    // ジャパンカップ 2026: 1st 500,000 千円, 2nd 200,000 千円 → 25,000 / 10,000 万円
    const jc = flat('open', '3+', 'G1', [500000, 200000, 130000, 75000, 50000]);
    expect(earningsGain(jc, 1)).toBe(25000);
    expect(earningsGain(jc, 2)).toBe(10000);
    expect(earningsGain(jc, 3)).toBe(0);
    expect(earningsGain(flat('open', '2', 'G3', [33000, 13000, 0, 0, 0]), 1)).toBe(1600);
    expect(earningsGain(flat('open', '2', 'G3', [33000, 13000, 0, 0, 0]), 2)).toBe(600);
    expect(earningsGain({ section: 'jump', age: '3+', class: 'open', grade: null, special: true, prize: [0, 0, 0, 0, 0] }, 1)).toBe(750);
  });

  it('demotes four-year-olds at the summer meetings until 2018', () => {
    expect(demotedEarnings(1500)).toBe(750);
    expect(classOf(5, demotedEarnings(1500))).toBe('win2');
    expect(classOf(5, demotedEarnings(900))).toBe('win1');
    expect(weekday(summerStart(2015))).toBe(6);
    expect(summerStart(2018) >= '2018-06-06').toBe(true);
  });

  it('lets a horse run in its class or above', () => {
    expect(eligibleForClass('newcomer', 'newcomer')).toBe(true);
    expect(eligibleForClass('maiden', 'newcomer')).toBe(false);
    expect(eligibleForClass('maiden', 'maiden')).toBe(true);
    expect(eligibleForClass('win1', 'maiden')).toBe(false);
    expect(eligibleForClass('win1', 'win2')).toBe(true);
    expect(eligibleForClass('win2', 'win1')).toBe(false);
    expect(eligibleForClass('maiden', 'open')).toBe(false);
    expect(eligibleForClass('win1', 'open')).toBe(true);
  });
});

describe('the 2026 programme as the template of every year (Phase 10-C)', () => {
  it('holds the whole 2026 season', () => {
    expect(TEMPLATE.races.length).toBe(3468);
    const g1 = TEMPLATE.races.filter((r) => r.grade === 'G1' || r.grade === 'JG1');
    expect(g1.length).toBe(26);
    for (const r of g1) expect(g1CodeOf(r.name), r.name ?? '').not.toBeNull();
    const jc = TEMPLATE.races.find((r) => r.name === 'ジャパンカップ');
    expect(jc).toMatchObject({ date: '2026-11-29', venue: 'tokyo', raceNo: 12, distance: 2400, surface: 'turf' });
    // every race day: races 1–12 at each venue
    const byDay = new Map<string, number[]>();
    for (const r of TEMPLATE.races) byDay.set(`${r.date}-${r.venue}`, [...(byDay.get(`${r.date}-${r.venue}`) ?? []), r.raceNo]);
    for (const [k, nos] of byDay) expect([...nos].sort((a, b) => a - b), k).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    for (const r of TEMPLATE.races) {
      expect(r.maxRunners).toBeGreaterThanOrEqual(8);
      expect(r.maxRunners).toBeLessThanOrEqual(18);
      if (r.section === 'jump') expect(r.surface).toBe('jump');
    }
    expect(TEMPLATE.races.filter((r) => r.fillies).length).toBeGreaterThan(300);
  });

  it('moves the programme to any year by whole weeks', () => {
    expect(weekShift(2026)).toBe(0);
    for (let y = 2000; y <= 2026; y++) {
      expect(Math.abs(weekShift(y) % 7)).toBe(0);
      const p = programFor(TEMPLATE, y);
      expect(p.length).toBe(TEMPLATE.races.length);
      for (const r of p) expect(r.date.slice(0, 4)).toBe(String(y));
      const days = raceDays(p);
      expect(days.length).toBe(raceDays(programFor(TEMPLATE, 2026)).length);
    }
    const t = TEMPLATE.races[0]!;
    expect(weekday(shiftDate(t.date, 2003))).toBe(weekday(t.date));
    expect(shiftDate('2026-11-29', 2026)).toBe('2026-11-29');
  });

  it('prints the classes and ages of the year', () => {
    const p2000 = programFor(TEMPLATE, 2000);
    expect(p2000.find((r) => r.class === 'win1')?.classLabel).toBe('500万円以下');
    expect(p2000.find((r) => r.age === '3')?.ageLabel).toBe('4歳');
    const p2020 = programFor(TEMPLATE, 2020);
    expect(p2020.find((r) => r.class === 'win2')?.classLabel).toBe('2勝クラス（1000万円以下）');
    const p2019 = programFor(TEMPLATE, 2019);
    expect(p2019.filter((r) => r.class === 'win1' && r.date < '2019-06-08').every((r) => r.classLabel === '500万円以下')).toBe(true);
    expect(p2019.filter((r) => r.class === 'win1' && r.date >= '2019-06-08').every((r) => r.classLabel.startsWith('1勝クラス'))).toBe(true);
  });

  it('runs a GI on its real date and course of that year, and as a GII before it was a GI', () => {
    const history: G1Running[] = [
      { code: 'arima', year: 2000, date: '2000-12-24', venue: 'nakayama', surface: 'turf', distance: 2500 },
      { code: 'jcd', year: 2000, date: '2000-11-25', venue: 'tokyo', surface: 'dirt', distance: 2100, name: 'ジャパンカップダート' },
    ];
    const p = programFor(TEMPLATE, 2000, history);
    expect(p.find((r) => r.g1Code === 'arima')).toMatchObject({ date: '2000-12-24', grade: 'G1', notYetG1: false });
    expect(p.find((r) => r.g1Code === 'jcd')).toMatchObject({ venue: 'tokyo', distance: 2100, surface: 'dirt', name: 'ジャパンカップダート' });
    // the GI keeps its code under the old name
    expect(p.find((r) => r.g1Code === 'arima')?.name).toBe('有馬記念');
    expect(p.find((r) => r.g1Code === 'osaka')).toMatchObject({ grade: 'G2', notYetG1: true });
  });
});
