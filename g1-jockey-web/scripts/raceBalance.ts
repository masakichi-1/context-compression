/**
 * Balance report (spec §16-4): runs N races of the 18-horse sample field with
 * different seeds and summarises who wins and how.
 * Usage: npx vite-node scripts/raceBalance.ts [races=50] [distance=2000] [going=firm]
 */
import field from '../public/data/horses/sample-field.json';
import ais from '../public/data/jockeys/sample-ai-jockeys.json';
import toto from '../public/data/courses/sample-toto-turf.json';
import { parseCourse, parseHorse, parseJockey } from '../src/data/Validation';
import { RaceManager } from '../src/racing/RaceManager';
import type { Going } from '../src/core/Types';
import { RandomGenerator } from '../src/core/RandomGenerator';

const N = Number(process.argv[2] ?? 50);
const distance = Number(process.argv[3] ?? 2000);
const going = (process.argv[4] ?? 'firm') as Going;
const horses = (field as unknown[]).map(parseHorse);
const jockeys = (ais as unknown[]).map(parseJockey);
const course = parseCourse(toto);

const winsByStyle: Record<string, number> = {};
const top3ByStyle: Record<string, number> = {};
const winsByHorse: Record<string, number> = {};
const winnerLane: number[] = [];
let blocked = 0;
let contacts = 0;
let spread = 0;
let first1000 = 0;
let winTime = 0;
let unfinished = 0;
const t0 = performance.now();
for (let k = 0; k < N; k++) {
  // Rotate gate draw each race so no horse always has the same gate.
  // Race-day form (調子) varies from race to race.
  const form = new RandomGenerator(`form-${k}`);
  const entries = horses.map((h, i) => ({
    horse: h,
    jockey: jockeys[i]!,
    day: { condition: Math.min(1, Math.max(0, 0.5 + form.gaussian(0, 0.15))), motivation: 0.5 },
  }));
  const shift = k % entries.length;
  const draw = [...entries.slice(shift), ...entries.slice(0, shift)];
  const r = RaceManager.run({ course, distance, going, seed: `balance-${k}`, entries: draw });
  if (!r.finished) unfinished++;
  const w = r.runners[0]!;
  winsByStyle[w.runningStyle] = (winsByStyle[w.runningStyle] ?? 0) + 1;
  winsByHorse[w.horseName] = (winsByHorse[w.horseName] ?? 0) + 1;
  for (const x of r.runners.slice(0, 3)) top3ByStyle[x.runningStyle] = (top3ByStyle[x.runningStyle] ?? 0) + 1;
  winnerLane.push(w.meanLane);
  blocked += r.runners.reduce((a, x) => a + x.blockedSeconds, 0);
  contacts += r.totalContacts;
  spread += r.runners.at(-1)!.time - w.time;
  first1000 += r.first1000;
  winTime += w.time;
}
const pct = (v: number, of: number) => `${((v / of) * 100).toFixed(0)}%`;
console.log(`${N} races, ${distance} m ${going}, wall ${((performance.now() - t0) / 1000).toFixed(1)} s, unfinished ${unfinished}`);
console.log('field styles: front 3, stalker 5, midpack 5, closer 5');
console.log('wins by style :', Object.entries(winsByStyle).map(([k, v]) => `${k} ${v} (${pct(v, N)})`).join(', '));
console.log('top3 by style :', Object.entries(top3ByStyle).map(([k, v]) => `${k} ${v}`).join(', '));
console.log('distinct winners:', Object.keys(winsByHorse).length, '— max wins by one horse:', Math.max(...Object.values(winsByHorse)));
console.log(`mean winner time ${(winTime / N).toFixed(2)} s, first 1000 m ${(first1000 / N).toFixed(1)} s, 1st→last ${(spread / N).toFixed(2)} s`);
console.log(`winner mean lane: median ${winnerLane.sort((a, b) => a - b)[Math.floor(N / 2)]!.toFixed(1)} m (min ${winnerLane[0]!.toFixed(1)}, max ${winnerLane.at(-1)!.toFixed(1)})`);
console.log(`blocked horse-seconds per race ${(blocked / N).toFixed(1)}, contacts per race ${(contacts / N).toFixed(0)}`);
