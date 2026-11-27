// Screenshot of a real race (needs `npm run preview`). Usage: node scripts/shotRace.mjs out.png [seconds] [cameraKey] [query]
import { chromium } from '@playwright/test';
const [out, secs = '6', camKey = '2', query = '?quality=medium'] = process.argv.slice(2);
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
p.on('console', (m) => m.type() === 'error' && console.log('console error:', m.text()));
await p.goto(`http://localhost:4173/${query}`);
await p.getByRole('button', { name: 'レースに出る' }).click();
await p.getByTestId('setup-start').click();
await p.getByTestId('hud').waitFor({ timeout: 30000 });
await p.keyboard.press(camKey);
await p.waitForTimeout(Number(secs) * 1000);
await p.getByTestId('race-canvas').screenshot({ path: out });
await b.close();
