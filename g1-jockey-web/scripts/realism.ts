/**
 * Realism report: how often the favourite wins, how much the draw matters, how fast the finish is, and
 * which styles a slow or a fast pace favours. Compare with typical JRA figures: 1番人気 wins about 30–33%
 * and is placed about 60–65%; the draw is worth a little (inner gates slightly better on most turf courses);
 * a 2000 m open-class turf race finishes its last 600 m in about 34–35.5 s.
 * Usage: npx vite-node scripts/realism.ts [races=60] [distance=2000] [quick|all] [venue course-id]
 */
import field from '../public/data/horses/sample-field.json';
import ais from '../public/data/jockeys/sample-ai-jockeys.json';
import toto from '../public/data/courses/sample-toto-turf.json';
import { parseCourse, parseHorse, parseJockey } from '../src/data/Validation';
import { RaceManager } from '../src/racing/RaceManager';
import { RandomGenerator } from '../src/core/RandomGenerator';
import { horseRating } from '../src/horse/HorseEntity';
import { builtVenue } from '../src/tests/helpers/jra';

const N = Number(process.argv[2] ?? 60);
const distance = Number(process.argv[3] ?? 2000);
const horses = (field as unknown[]).map(parseHorse);
const jockeys = (ais as unknown[]).map(parseJockey);
// optional 5th/6th arguments: a JRA venue and course id, e.g. nakayama nakayama-turf-inner-A
const course = process.argv[5] ? builtVenue(process.argv[5]).find((b) => b.data.id === process.argv[6])!.data : parseCourse(toto);

function report(label: string, tempo: number | undefined) {
  const byRank = Array.from({ length: horses.length }, () => ({ win: 0, top3: 0, place: 0 }));
  const byGate = Array.from({ length: horses.length }, () => ({ win: 0, place: 0, lane: 0, dist: 0, p1: 0, blk: 0 }));
  const styleWin: Record<string, number> = {};
  const styleTop3: Record<string, number> = {};
  let last600 = 0;
  let first1000 = 0;
  let winTime = 0;
  let spread = 0;
  for (let k = 0; k < N; k++) {
    const form = new RandomGenerator(`real-form-${label}-${k}`);
    const days = horses.map(() => ({ condition: Math.min(1, Math.max(0, 0.5 + form.gaussian(0, 0.15))), motivation: 0.5 }));
    // the favourite: the market reads ability and the paddock (condition), not perfectly
    const score = horses.map((h, i) => horseRating(h) + 8 * (days[i]!.condition - 0.5) + form.gaussian(0, 1.5));
    const rank = score.map((_, i) => i).sort((a, b) => score[b]! - score[a]!);
    const order = [...horses.keys()];
    // random draw
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(form.next() * (i + 1));
      [order[i], order[j]] = [order[j]!, order[i]!];
    }
    const entries = order.map((hi) => ({ horse: horses[hi]!, jockey: jockeys[hi]!, day: days[hi]! }));
    const r = RaceManager.run({ course, distance, going: 'firm', seed: `real-${label}-${k}`, entries, ...(tempo ? { tempo } : {}) });
    for (const x of r.runners) {
      const hi = order[x.index]!;
      const rk = rank.indexOf(hi);
      byRank[rk]!.place += x.place;
      if (x.place === 1) byRank[rk]!.win++;
      if (x.place <= 3) byRank[rk]!.top3++;
      byGate[x.index]!.place += x.place;
      byGate[x.index]!.lane += x.meanLane;
      byGate[x.index]!.p1 += x.placeAt[0] ?? 0;
      byGate[x.index]!.blk += x.blockedSeconds;
      byGate[x.index]!.dist += Number.isFinite(x.extraDistance) ? x.extraDistance : 0;
      if (x.place === 1) byGate[x.index]!.win++;
      if (x.place <= 3) styleTop3[x.runningStyle] = (styleTop3[x.runningStyle] ?? 0) + 1;
    }
    const w = r.runners[0]!;
    styleWin[w.runningStyle] = (styleWin[w.runningStyle] ?? 0) + 1;
    last600 += w.last600;
    first1000 += r.first1000;
    winTime += w.time;
    spread += r.runners.at(-1)!.time - w.time;
  }
  const pct = (v: number) => `${((v / N) * 100).toFixed(0)}%`;
  console.log(`\n== ${label} (${N} races, ${distance} m) ==`);
  console.log('人気 1..5 win:', byRank.slice(0, 5).map((x) => pct(x.win)).join(' '), ' top3:', byRank.slice(0, 5).map((x) => pct(x.top3)).join(' '));
  console.log('人気 mean place 1,2,3,9,18:', [0, 1, 2, 8, 17].map((i) => (byRank[i]!.place / N).toFixed(1)).join(' '));
  const g = (a: number, b: number) => byGate.slice(a, b).reduce((s, x) => s + x.place, 0) / (N * (b - a));
  console.log(`gate mean place: 1-6 ${g(0, 6).toFixed(2)}  7-12 ${g(6, 12).toFixed(2)}  13-18 ${g(12, 18).toFixed(2)}`);
  console.log('gate mean lane (m):', byGate.map((x) => (x.lane / N).toFixed(1)).join(' '));
  console.log('gate place at 1/4:', byGate.map((x) => (x.p1 / N).toFixed(1)).join(' '));
  console.log('gate blocked s:', byGate.map((x) => (x.blk / N).toFixed(0)).join(' '));
  console.log('gate extra distance (m):', byGate.map((x) => (x.dist / N).toFixed(0)).join(' '));
  console.log('wins by style:', JSON.stringify(styleWin), ' top3:', JSON.stringify(styleTop3));
  console.log(`winner ${(winTime / N).toFixed(1)} s, first 1000 ${(first1000 / N).toFixed(1)} s, winner last 600 ${(last600 / N).toFixed(2)} s, 1st→last ${(spread / N).toFixed(1)} s`);
}

report('natural', undefined);
if (process.argv[4] !== 'quick' && process.argv[4] !== 'natural') {
  report('slow', 0.965);
  report('fast', 1.035);
}
