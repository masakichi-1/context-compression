// Reads the dev-view perf readout (fps / draw calls) of an 18-horse race per quality preset.
// Needs `npm run preview`. Headless Chromium renders WebGL in software, so its fps is NOT a
// device number; draw-call counts are independent of the GPU. Usage: node scripts/perfRace.mjs [secs]
import { chromium } from '@playwright/test';
const secs = Number(process.argv[2] ?? '8');
const b = await chromium.launch();
for (const q of (process.env.QUAL ?? 'low,medium,high').split(',')) {
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
  p.on('console', (m) => m.type() === 'error' && console.log('console error:', m.text()));
  await p.goto(`http://localhost:4173/${process.env.Q ?? ''}`);
  await p.getByRole('button', { name: '開発用ツール' }).click();
  await p.getByLabel('画質').selectOption(q);
  await p.getByTestId('race3d-start').click();
  await p.getByTestId('race3d-hud').waitFor({ timeout: 30000 });
  const out = [];
  for (const cam of ['1', '2', '5']) {
    await p.keyboard.press(cam);
    await p.waitForTimeout(secs * 1000);
    out.push(`cam${cam}: ${await p.getByTestId('race3d-perf').textContent()}`);
  }
  console.log(q.padEnd(6), out.join(' | '));
  await p.close();
}
await b.close();
