/**
 * Value of a running style, independent of horse quality (spec §16-4):
 * the same horses are run as each running style in the same fields.
 * Usage: npx vite-node scripts/styleValue.ts [seeds=8]
 */
import field from '../public/data/horses/sample-field.json';
import ais from '../public/data/jockeys/sample-ai-jockeys.json';
import toto from '../public/data/courses/sample-toto-turf.json';
import { parseCourse, parseHorse, parseJockey } from '../src/data/Validation';
import { RaceManager } from '../src/racing/RaceManager';
import type { RunningStyle } from '../src/horse/HorseAttributes';

const seeds = Number(process.argv[2] ?? 8);
const horses = (field as unknown[]).map(parseHorse);
const jockeys = (ais as unknown[]).map(parseJockey);
const course = parseCourse(toto);
const styles: RunningStyle[] = ['front', 'stalker', 'midpack', 'closer'];
// test horses: a few mid-field horses of different styles
const subjects = [2, 6, 10, 15];
const sum: Record<string, { place: number; n: number; top3: number }> = {};
for (const idx of subjects) {
  for (const st of styles) {
    for (let k = 0; k < seeds; k++) {
      const entries = horses.map((h, i) => ({
        horse: i === idx ? { ...h, aptitudes: { ...h.aptitudes, runningStyle: st } } : h,
        jockey: jockeys[i]!,
      }));
      const r = RaceManager.run({ course, distance: 2000, going: 'firm', seed: `sv-${idx}-${k}`, entries });
      const me = r.runners.find((x) => x.index === idx)!;
      const a = (sum[st] ??= { place: 0, n: 0, top3: 0 });
      a.place += me.place;
      a.n++;
      if (me.place <= 3) a.top3++;
    }
  }
}
for (const st of styles) {
  const a = sum[st]!;
  console.log(`${st.padEnd(8)} mean place ${(a.place / a.n).toFixed(2)}  top3 ${a.top3}/${a.n}`);
}
