/**
 * Physics throughput benchmark: 18 independent horses (no interaction yet) over 2000 m at 60 Hz.
 * Usage: npx vite-node scripts/benchPhysics.ts
 */
import toto from '../public/data/courses/sample-toto-turf.json';
import horsesRaw from '../public/data/horses/sample-horses.json';
import { DEFAULT_PHYSICS_CONFIG } from '../src/config/PhysicsConfig';
import { parseCourse, parseHorse } from '../src/data/Validation';
import { NORMAL_RACE_DAY } from '../src/horse/HorseEntity';
import { HorsePhysics } from '../src/physics/HorsePhysics';
import { RaceCourse } from '../src/racing/RaceCourse';
import jockeysRaw from '../public/data/jockeys/sample-jockeys.json';
import { parseJockey } from '../src/data/Validation';
import { PlayerController } from '../src/controller/PlayerController';
import { RandomGenerator } from '../src/core/RandomGenerator';
import { NEUTRAL_RIDER_INPUT, SOLO_RACE_CONTEXT } from '../src/core/Types';

const horses = (horsesRaw as unknown[]).map(parseHorse);
const course = new RaceCourse(parseCourse(toto), 2000, 'firm');
const field = Array.from({ length: 18 }, (_, i) => {
  const h = { ...horses[i % horses.length]!, id: `h${i}` };
  const phys = new HorsePhysics(h, NORMAL_RACE_DAY, course, DEFAULT_PHYSICS_CONFIG);
  return { phys, state: phys.createInitialState(1 + i * 1.4) };
});

const dt = 1 / 60;
const runs = 5;
const results: number[] = [];
let ticks = 0;
for (let r = 0; r < runs; r++) {
  for (const f of field) Object.assign(f.state, f.phys.createInitialState(f.state.lane));
  const t0 = performance.now();
  ticks = 0;
  while (field.some((f) => f.state.courseProgress < 2000)) {
    for (const f of field) f.phys.step(f.state, { effort: 0.93, steer: 0 }, dt);
    ticks++;
  }
  results.push(performance.now() - t0);
}
results.sort((a, b) => a - b);
const median = results[Math.floor(runs / 2)]!;
const perTick = (median / ticks) * 1000;
console.log(`18 horses, 2000 m, ${ticks} ticks (${(ticks / 60).toFixed(1)} s sim)`);
console.log(`median wall ${median.toFixed(1)} ms → ${perTick.toFixed(1)} µs per 18-horse tick`);
console.log(`budget at 60 Hz: 16667 µs/frame → physics uses ${((perTick / 16667) * 100).toFixed(2)}%`);
console.log(`faster than real time by ×${((ticks / 60) * 1000 / median).toFixed(0)}`);

// --- with the Phase 2 rider layer (PlayerController per horse) ---
const jockey = parseJockey((jockeysRaw as unknown[])[1]);
const ridden = Array.from({ length: 18 }, (_, i) => {
  const h = { ...horses[i % horses.length]!, id: `r${i}` };
  const phys = new HorsePhysics(h, NORMAL_RACE_DAY, course, DEFAULT_PHYSICS_CONFIG);
  return { phys, ctrl: new PlayerController(h, jockey, phys, new RandomGenerator(i)), state: phys.createInitialState(1 + i * 1.4) };
});
const rr: number[] = [];
let rticks = 0;
for (let r = 0; r < runs; r++) {
  for (const f of ridden) Object.assign(f.state, f.phys.createInitialState(f.state.lane));
  const t0 = performance.now();
  rticks = 0;
  while (ridden.some((f) => f.state.courseProgress < 2000) && rticks < 60 * 300) {
    for (const f of ridden) {
      const cmd = f.ctrl.command(f.state, { ...NEUTRAL_RIDER_INPUT, restrain: 0.3, pushStroke: rticks % 26 === 0 }, SOLO_RACE_CONTEXT(rticks / 60), 0.5, dt);
      f.ctrl.observe(f.state, f.phys.step(f.state, cmd, dt), dt);
    }
    rticks++;
  }
  rr.push(performance.now() - t0);
}
rr.sort((a, b) => a - b);
const rmed = rr[Math.floor(runs / 2)]!;
const rPer = (rmed / rticks) * 1000;
console.log(`\nwith rider layer: ${rPer.toFixed(1)} µs per 18-horse tick → ${((rPer / 16667) * 100).toFixed(2)}% of a 60 Hz frame`);

// --- full Phase 3 race: 18 horses, AI jockeys, pack, contact ---
import fieldRaw from '../public/data/horses/sample-field.json';
import aiRaw from '../public/data/jockeys/sample-ai-jockeys.json';
import { RaceManager } from '../src/racing/RaceManager';
const fieldH = (fieldRaw as unknown[]).map(parseHorse);
const fieldJ = (aiRaw as unknown[]).map(parseJockey);
const raceTimes: number[] = [];
let raceSim = 0;
for (let r = 0; r < runs; r++) {
  const t0 = performance.now();
  const res = RaceManager.run({ course: parseCourse(toto), distance: 2000, going: 'firm', seed: `bench-${r}`, entries: fieldH.map((horse, i) => ({ horse, jockey: fieldJ[i]! })) });
  raceTimes.push(performance.now() - t0);
  raceSim = res.simulatedSeconds;
}
raceTimes.sort((a, b) => a - b);
const raceMed = raceTimes[Math.floor(runs / 2)]!;
const racePerTick = (raceMed / (raceSim * 60)) * 1000;
console.log(`\nfull race with AI: ${raceMed.toFixed(0)} ms for ${raceSim.toFixed(0)} s → ${racePerTick.toFixed(0)} µs per tick → ${((racePerTick / 16667) * 100).toFixed(2)}% of a 60 Hz frame`);
