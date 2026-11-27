/**
 * Headless career simulation (fast model for every race): does a rookie who
 * accepts every offer progress from maiden races to graded races and G1?
 * Usage: npx vite-node scripts/careerSim.ts [seasons=3] [seed=sim]
 */
import { readFileSync } from 'node:fs';
import { CalendarManager } from '../src/career/CalendarManager';
import { CareerManager } from '../src/career/CareerManager';
import { reputation } from '../src/career/CareerProgression';
import { RACE_CLASS_LABEL, WEEKS_PER_YEAR } from '../src/career/CareerTypes';
import { parseCourse, parseJockey } from '../src/data/Validation';

const seasons = Number(process.argv[2] ?? 3);
const seed = process.argv[3] ?? 'sim';
const read = (p: string) => JSON.parse(readFileSync(p, 'utf8')) as unknown;
const courses = ['public/data/courses/sample-toto-turf.json', 'public/data/courses/sample-nishihama-dirt.json'].map((p) => parseCourse(read(p)));
const ai = (read('public/data/jockeys/sample-ai-jockeys.json') as unknown[]).map(parseJockey);
const rookie = (read('public/data/jockeys/sample-jockeys.json') as unknown[]).map(parseJockey)[0]!;
const cm = CareerManager.newCareer(
  { seed, player: { name: 'プレイヤー', skills: rookie.skills }, aiJockeys: ai },
  { calendar: new CalendarManager(read('public/data/races/sample-calendar.json'), seed), courses },
);
const t0 = performance.now();
for (let w = 0; w < seasons * WEEKS_PER_YEAR; w++) {
  for (const o of cm.state.offers) cm.respond(o.raceId, true);
  for (const r of cm.pendingRides()) cm.quickPlayerRace(r.race.id);
  cm.advanceWeek();
  if ((w + 1) % 13 === 0) {
    const p = cm.player;
    const byClass: Record<string, number> = {};
    for (const h of cm.state.history.slice(-40)) byClass[h.raceClass] = (byClass[h.raceClass] ?? 0) + 1;
    const avgTrust = Object.values(cm.state.trust.owners).reduce((a, b) => a + b, 0) / cm.state.owners.length;
    console.log(
      `week ${String(w + 1).padStart(3)} rides ${String(p.record.rides).padStart(3)} wins ${String(p.record.wins).padStart(3)} graded ${p.record.gradedWins} G1 ${p.record.g1Wins} ` +
        `rep ${reputation(p, cm.state.week).toFixed(1)} skills ${Object.values(p.skills).map((v) => v.toFixed(0)).join('/')} ownerTrust ${avgTrust.toFixed(0)} ` +
        `mains ${cm.state.horses.filter((h) => h.mainJockeyId === 'player').length} recent classes ${Object.entries(byClass).map(([k, v]) => `${RACE_CLASS_LABEL[k as never]}:${v}`).join(' ')}`,
    );
  }
}
console.log('achievements:', cm.state.achievements.map((a) => `${a.id}@${a.week}`).join(', '));
console.log(`wall ${(performance.now() - t0).toFixed(0)} ms`);
