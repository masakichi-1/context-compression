// Phase 8-4 comparison shots (same framing before/after). Needs `npm run preview`.
// Usage: node scripts/shots.mjs <outDir> [name ...]
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';

export const SHOTS = {
  '1-horse-front': '?subject=horse&one&view=front',
  '1-horse-side': '?subject=horse&one&view=side',
  '1-horse-back': '?subject=horse&one&view=back',
  '1-horse-rear': '?subject=horse&one&view=rear',
  '2-tack-head': '?subject=horse&one&view=front&angle=0.75&dist=1.7&look=1.25,1.85,0&cy=2.0',
  '2-tack-saddle': '?subject=horse&one&view=side&dist=2.1&look=0.25,1.4,0&cy=1.75',
  '3-tack-fitted': '?subject=rider&pose=gallop&view=side&phase=0.3&dist=2.4&look=0.45,1.65,0&cy=1.95',
  '4-rider-side': '?subject=rider&pose=gallop&view=side&phase=0.3',
  '5-turf': '?subject=race&t=6&cam=free&eye=5,0.8,5&look=0,0.15,0&fov=50',
  '6-course': '?subject=race&t=2&cam=free&base=finish&eye=-150,32,-70&look=10,6,40&fov=55',
  '7-pov': '?subject=race&t=12&cam=jockeyPov',
  '8-rider-cam': '?subject=race&t=12&cam=rider',
  '9-field': '?subject=race&t=10&cam=broadcast',
};

const [out = 'shots', ...only] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const b = await chromium.launch();
for (const [name, query] of Object.entries(SHOTS)) {
  if (only.length && !only.includes(name)) continue;
  const p = await b.newPage({ viewport: { width: 1280, height: 860 } });
  p.on('console', (m) => m.type() === 'error' && console.log(name, 'console error:', m.text()));
  await p.goto(`http://localhost:4173/${query}`);
  await p.getByRole('button', { name: '開発用ツール' }).click();
  await p.getByRole('tab', { name: 'モデル確認' }).click();
  await p.getByTestId('model-status').filter({ hasText: '表示中' }).waitFor({ timeout: 60000 });
  await p.waitForTimeout(1800);
  await p.getByTestId('model-canvas').screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 85 });
  console.log('shot', name);
  await p.close();
}
await b.close();
