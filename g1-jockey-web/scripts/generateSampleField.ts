/**
 * Generates the development sample field (18 fictional horses + 18 AI jockeys).
 * Deterministic: same output every run. Usage: npx vite-node scripts/generateSampleField.ts
 * Output is flagged dataStatus "sample" — it is not game content.
 */
import { writeFileSync } from 'node:fs';
import { RandomGenerator } from '../src/core/RandomGenerator';
import type { HorseData } from '../src/horse/HorseEntity';
import type { RunningStyle } from '../src/horse/HorseAttributes';
import type { JockeyData } from '../src/jockey/JockeyEntity';

const rng = new RandomGenerator('sample-field-v1');
const r = (lo: number, hi: number) => Math.round(rng.range(lo, hi));
const words = ['アオバ', 'ハヤテ', 'シラユキ', 'ミナモ', 'カザハナ', 'トキワ', 'ツバメ', 'ホムラ', 'イナズマ', 'コハク', 'サクヤ', 'ナギサ', 'ヒバリ', 'モミジ', 'ルリ', 'カスミ', 'ヤマブキ', 'スバル'];
const styles: RunningStyle[] = ['front', 'front', 'front', 'stalker', 'stalker', 'stalker', 'stalker', 'stalker', 'midpack', 'midpack', 'midpack', 'midpack', 'midpack', 'closer', 'closer', 'closer', 'closer', 'closer'];
const coats = ['bay', 'dark bay', 'chestnut', 'grey', 'black'];

// Class (overall ability level) is spread evenly within each running style, so
// balance tests compare tactics rather than a lucky draw of abilities.
const classLevels = [68, 60, 53, 68, 64, 58, 55, 51, 69, 63, 60, 56, 52, 66, 63, 59, 57, 52];
const horses: HorseData[] = styles.map((style, i) => {
  const c = 61 + (classLevels[i]! - 60) * 0.6; // a graded-race field: ~56..66
  const a = (offset = 0, spread = 6) => Math.max(20, Math.min(95, Math.round(c + offset + rng.range(-spread, spread))));
  const off = {
    front: { speed: 2, acceleration: 4, burst: -4 },
    stalker: { speed: 1, acceleration: 1, burst: 0 },
    midpack: { speed: 0, acceleration: 0, burst: 2 },
    closer: { speed: 0, acceleration: -2, burst: 6 },
  }[style];
  return {
    id: `sample-field-${String(i + 1).padStart(2, '0')}`,
    name: `サンプル${words[i]}`,
    sex: rng.pick(['colt', 'filly', 'gelding'] as const),
    age: r(3, 6),
    coat: rng.pick(coats),
    dataStatus: 'sample',
    abilities: {
      speed: a(off.speed),
      acceleration: a(off.acceleration),
      endurance: a(0, 8),
      burst: a(off.burst),
      power: a(0, 10),
      guts: r(40, 80),
      handling: r(40, 80),
      balance: a(0, 10),
      temperament: r(15, 85) + (style === 'front' ? 4 : 0),
      pitchAptitude: r(25, 75),
      strideAptitude: r(25, 75),
      fatigueResistance: a(-5, 8),
    },
    aptitudes: {
      surface: { turf: r(60, 90), dirt: r(30, 70) },
      heavyGoing: r(30, 80),
      distance: { min: 1600, max: 2400 },
      runningStyle: style,
    },
    lateralBias: Math.round(rng.range(-0.35, 0.35) * 100) / 100,
    quirks: { idling: r(10, 70), whipResponse: r(35, 80) },
  };
});

const surnames = ['青木', '石川', '上田', '大野', '加藤', '木村', '小林', '斎藤', '佐野', '高橋', '田中', '中村', '西田', '野口', '原田', '藤井', '松本', '山口'];
const jockeys: JockeyData[] = surnames.map((s, i) => ({
  id: `sample-ai-${String(i + 1).padStart(2, '0')}`,
  name: `${s}（サンプルAI騎手）`,
  dataStatus: 'sample',
  skills: {
    restraint: r(45, 85),
    pushing: r(45, 85),
    whip: r(40, 85),
    balance: r(45, 85),
    rhythm: r(40, 85),
    perception: r(40, 85),
  },
  style: { aggression: r(15, 85), railPreference: r(15, 85), patience: r(15, 85), riskTolerance: r(15, 85) },
}));

writeFileSync('public/data/horses/sample-field.json', JSON.stringify(horses, null, 2) + '\n');
writeFileSync('public/data/jockeys/sample-ai-jockeys.json', JSON.stringify(jockeys, null, 2) + '\n');
console.log(`wrote ${horses.length} horses, ${jockeys.length} jockeys`);
