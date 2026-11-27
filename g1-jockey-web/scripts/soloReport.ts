/**
 * Prints a Phase 1 physics report: riding plans × horses × courses.
 * Usage: npm run sim:solo
 */
import toto from '../public/data/courses/sample-toto-turf.json';
import nishi from '../public/data/courses/sample-nishihama-dirt.json';
import horsesRaw from '../public/data/horses/sample-horses.json';
import { parseCourse, parseHorse } from '../src/data/Validation';
import { RidingPlans, runSolo, type RidingPlan } from '../src/simulation/SoloRun';
import type { Going } from '../src/core/Types';

const horses = (horsesRaw as unknown[]).map(parseHorse);
const courses = [parseCourse(toto), parseCourse(nishi)];

const plans: [string, RidingPlan][] = [
  ['all-out (1.00)', RidingPlans.constant(1)],
  ['steady 0.94', RidingPlans.constant(0.94)],
  ['hold 0.94, kick 400m', RidingPlans.holdThenKick(0.94, 400)],
  ['hold 0.90, kick 1000m', RidingPlans.holdThenKick(0.9, 1000)],
  ['hold 0.90, kick 300m', RidingPlans.holdThenKick(0.9, 300)],
  ['hold 0.86, kick 200m', RidingPlans.holdThenKick(0.86, 200)],
];

const fmt = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`;

function report(distance: number, going: Going, courseIdx = 0) {
  const course = courses[courseIdx]!;
  console.log(`\n=== ${course.name} ${distance}m going=${going} ===`);
  for (const horse of horses) {
    console.log(`  -- ${horse.name}`);
    for (const [name, plan] of plans) {
      const r = runSolo({ horse, course, distance, going, plan });
      const last600 = r.finishTime - (r.splits.find((s) => s.distance === distance - 600)?.time ?? NaN);
      const last200 = r.finishTime - (r.splits.find((s) => s.distance === distance - 200)?.time ?? NaN);
      console.log(
        `     ${name.padEnd(22)} ${fmt(r.finishTime)}  last600 ${last600.toFixed(2)}s last200 ${last200.toFixed(2)}s  ` +
          `vmax ${r.maxSpeed.toFixed(2)}  stam ${(r.finalState.stamina * 100).toFixed(0)}%  fat ${(r.finalState.fatigue * 100).toFixed(0)}%`,
      );
    }
  }
}

const t0 = performance.now();
report(1200, 'firm');
report(2000, 'firm');
report(2000, 'soft');
report(3000, 'firm');
report(1400, 'firm', 1);
console.log(`\nwall time ${(performance.now() - t0).toFixed(0)} ms`);
