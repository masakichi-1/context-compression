import { describe, expect, it } from 'vitest';
import { Commentator, type CommentaryRunner, type CommentarySnapshot } from '../../ui/RaceScreen/Commentary';

const names = ['アオ', 'ハヤテ', 'シラユキ', 'ミナモ', 'カザハナ', 'トキワ'];
const field = (progress: number[], finished = false): CommentaryRunner[] => progress.map((p, i) => ({ no: i + 1, name: names[i]!, progress: p, finished: finished && p >= 2000 }));
const snap = (elapsed: number, progress: number[], me = 4, distance = 2000, started = true): CommentarySnapshot => ({ elapsed, started, distance, runners: field(progress), me });

describe('実況 (Phase 10-G)', () => {
  it('says nothing before the gate opens, then announces the start', () => {
    const c = new Commentator();
    expect(c.update(snap(0, [0, 0, 0, 0, 0, 0], 4, 2000, false))).toBeNull();
    expect(c.update(snap(0.1, [0, 0, 0, 0, 0, 0]))?.text).toContain('スタート');
  });

  it('follows the race: front runner, halfway, 残り800, the straight, 残り200 and the finish, each once', () => {
    const c = new Commentator();
    const lines: string[] = [];
    // the horse numbered 3 leads throughout; 5 (the player) trails
    for (let t = 0; t < 140; t += 0.5) {
      const lead = Math.min(2010, t * 16);
      const prog = [lead - 20, lead - 14, lead, lead - 8, lead - 40, lead - 30];
      const r = c.update({ elapsed: t, started: true, distance: 2000, runners: prog.map((p, i) => ({ no: i + 1, name: names[i]!, progress: p, finished: p >= 2000 })), me: 4 });
      if (r) lines.push(r.text);
    }
    const all = lines.join('\n');
    expect(all).toContain('スタート');
    expect(all).toContain('先手を取ったのは3番シラユキ');
    expect(all).toContain('中間点');
    expect(all).toContain('残り800');
    expect(all).toContain('直線');
    expect(all).toContain('残り200');
    expect(all).toContain('3番シラユキ、ゴールイン');
    // nothing is repeated
    for (const key of ['中間点', '残り800', '直線に向きます', '残り200', 'ゴールイン']) expect(lines.filter((l) => l.includes(key))).toHaveLength(1);
  });

  it('announces a change of the lead, but not more often than every few seconds', () => {
    const c = new Commentator();
    const out: string[] = [];
    for (let t = 0; t < 60; t += 0.5) {
      // from 12 s on, horse 2 passes horse 1 and then they swap back and forth every 0.5 s
      const swap = t >= 12 && Math.floor(t / 0.5) % 2 === 0;
      const base = t * 15;
      const prog = [base + (swap ? 0 : 6), base + (swap ? 6 : 0), base - 30, base - 40, base - 50, base - 60];
      const r = c.update(snap(t, prog));
      if (r) out.push(`${t}:${r.text}`);
    }
    const leads = out.filter((l) => l.includes('先頭に立ちました'));
    expect(leads.length).toBeGreaterThan(0);
    const times = leads.map((l) => Number(l.split(':')[0]));
    for (let i = 1; i < times.length; i++) expect(times[i]! - times[i - 1]!).toBeGreaterThanOrEqual(4);
  });

  it('tells the player when their horse moves up into the first three, and when it finishes', () => {
    const c = new Commentator();
    let said = '';
    for (let t = 1; t < 80; t += 0.5) {
      const lead = t * 15;
      const mine = t < 25 ? lead - 90 : lead - 4; // the player's horse (index 4) moves up at 25 s
      const r = c.update(snap(t, [lead, lead - 10, lead - 20, lead - 30, mine, lead - 60]));
      if (r?.text.includes('あなたの')) said += r.text;
    }
    expect(said).toContain('5番カザハナ');
  });

  it('a fall is announced at once, once, and the fallen horse is not counted as running or as having finished', () => {
    const c = new Commentator();
    const lines: string[] = [];
    for (let t = 0.5; t < 60; t += 0.5) {
      const lead = t * 16;
      const prog = [lead, lead - 10, lead - 20, lead - 30, lead - 40, lead - 50];
      const runners = prog.map((p, i) => ({ no: i + 1, name: names[i]!, progress: i === 2 && t >= 20 ? 320 : p, finished: false, fell: i === 2 && t >= 20 }));
      const r = c.update({ elapsed: t, started: true, distance: 2000, runners, me: 4 });
      if (r) lines.push(`${t}:${r.text}`);
    }
    const falls = lines.filter((l) => l.includes('落馬'));
    expect(falls).toHaveLength(1);
    expect(falls[0]).toContain('3番シラユキが落馬');
    expect(lines.some((l) => l.includes('ゴールイン'))).toBe(false);
    // the field goes on without it: 先頭 is never the fallen horse
    expect(lines.filter((l) => l.includes('先頭に立ちました')).every((l) => !l.includes('シラユキ'))).toBe(true);
  });
});
