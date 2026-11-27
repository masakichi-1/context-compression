// Screenshot of the dev model viewer (needs `npm run preview` running). Usage: node scripts/shotModel.mjs out.png [waitMs]
import { chromium } from '@playwright/test';
const out = process.argv[2];
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
p.on('console', (m) => m.type() === 'error' && console.log('console error:', m.text()));
await p.goto(`http://localhost:4173/${process.argv[4] ?? ''}`);
await p.getByRole('button', { name: '開発用ツール' }).click();
await p.getByRole('tab', { name: 'モデル確認' }).click();
await p.getByTestId('model-status').filter({ hasText: '表示中' }).waitFor({ timeout: 30000 });
await p.waitForTimeout(Number(process.argv[3] ?? 1500));
await p.getByTestId('model-canvas').screenshot({ path: out });
console.log(await p.getByTestId('model-status').textContent());
await b.close();
