import { expect, test, type Page } from '@playwright/test';

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}
const realErrors = (e: string[]) => e.filter((x) => !/GPU stall|GL Driver Message|WebGL/i.test(x));

/**
 * Phase 5 acceptance (spec §17): スタートからゴールまで1レースを正常に完走できる — through the real UI.
 * ?speed=4 runs the simulation faster (headless WebGL is slow); the race itself is unchanged.
 */
test('full flow: title → setup → countdown → race → finish → result & evaluation → replay → title', async ({ page }, info) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await page.goto('/?speed=4');
  await expect(page.getByRole('heading', { name: 'G1 JOCKEY WEB' })).toBeVisible();
  await page.getByRole('button', { name: 'レースに出る' }).click();

  await page.getByTestId('setup-distance').selectOption('1000');
  await page.getByTestId('setup-quality').selectOption('low');
  await page.getByTestId('setup-difficulty').selectOption('beginner');
  await page.getByRole('button', { name: /^4番/ }).click();
  await page.getByTestId('setup-start').click();

  // countdown, then the race starts
  await expect(page.getByTestId('banner')).toBeVisible({ timeout: 20_000 });
  const hud = page.getByTestId('hud');
  await expect(hud).toContainText('番手', { timeout: 20_000 });
  await expect(hud).toContainText('%'); // beginner shows the stamina as a number
  await page.waitForTimeout(3000);
  await page.screenshot({ path: info.outputPath('race-desktop.png') });

  // ride: hold, then push in the straight
  await page.keyboard.down('ArrowDown');
  await page.waitForTimeout(3000);
  await page.keyboard.up('ArrowDown');
  await page.keyboard.down('ArrowUp');
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Space');
    await page.waitForTimeout(400);
  }
  await page.keyboard.up('ArrowUp');

  // pause / resume
  await page.getByTestId('race-pause').click();
  await expect(page.getByText('一時停止中')).toBeVisible();
  await page.getByTestId('race-pause').click();

  // the race ends and the results appear
  await expect(page.getByRole('heading', { name: 'レース結果' })).toBeVisible({ timeout: 180_000 });
  await expect(page.getByTestId('result-table').locator('tbody tr')).toHaveCount(18);
  await expect(page.getByTestId('evaluation')).toBeVisible();
  await expect(page.getByTestId('eval-grade')).toHaveText(/^[SABCD]$/);
  await expect(page.getByTestId('my-place')).toContainText('着');
  await page.screenshot({ path: info.outputPath('result-desktop.png'), fullPage: true });

  // replay
  await page.getByTestId('to-replay').click();
  const t = page.getByTestId('replay-time');
  await expect(t).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('replay-seek').click();
  await page.waitForTimeout(1500);
  expect(Number((await t.textContent())!.replace(/[^\d.]/g, ''))).toBeGreaterThan(20);
  await page.getByTestId('replay-back').click();
  await page.getByTestId('to-title').click();
  await expect(page.getByRole('button', { name: '前回のレース結果' })).toBeVisible();
  expect(realErrors(errors)).toEqual([]);
});

for (const vp of [
  { name: 'phone', width: 375, height: 812 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'desktop', width: 1440, height: 900 },
]) {
  test(`screens fit at ${vp.name} size (no horizontal overflow) @compat`, async ({ page }, info) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: vp.width, height: vp.height });
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    await page.goto('/');
    expect(await overflow()).toBeLessThanOrEqual(0);
    await page.screenshot({ path: info.outputPath(`title-${vp.name}.png`) });
    await page.getByRole('button', { name: 'レースに出る' }).click();
    expect(await overflow()).toBeLessThanOrEqual(0);
    await page.screenshot({ path: info.outputPath(`setup-${vp.name}.png`), fullPage: true });
    await page.getByTestId('setup-quality').selectOption('low');
    await page.getByTestId('setup-start').click();
    await expect(page.getByTestId('hud')).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(1500);
    expect(await overflow()).toBeLessThanOrEqual(0);
    if (vp.name === 'phone') await expect(page.getByTestId('touchpad')).toBeVisible();
    await page.screenshot({ path: info.outputPath(`race-${vp.name}.png`) });
  });
}

/**
 * Phase 9-8: choose a JRA venue, course and official distance in the setup; the course panel
 * shows the official numbers and the plan; the race runs at the venue (its scene) to the finish.
 */
test('JRA venue: 新潟 芝 直線 1000m — course facts and plan, race to the finish', async ({ page }, info) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await page.goto('/?speed=4');
  await page.getByRole('button', { name: 'レースに出る' }).click();
  await page.getByTestId('setup-venue').selectOption('tokyo');
  const panel = page.getByTestId('course-info');
  await expect(panel).toContainText('2083.1m'); // 東京 芝 A: official lap
  await expect(panel).toContainText('525.9m');
  await expect(page.getByTestId('venue-plan')).toBeVisible();
  // distances are the official start distances of the chosen course
  const options = await page.getByTestId('setup-distance').locator('option').allTextContents();
  expect(options).toEqual(['1400m', '1600m', '1800m', '2000m', '2300m', '2400m', '2500m', '2600m', '3400m']);
  await page.getByTestId('setup-distance').selectOption('2000');
  await expect(panel).toContainText('ポケット');
  await page.screenshot({ path: info.outputPath('setup-tokyo.png'), fullPage: true });

  await page.getByTestId('setup-venue').selectOption('niigata');
  await page.getByTestId('setup-course').selectOption('niigata-turf-straight');
  await expect(panel).toContainText('直線');
  await expect(page.getByTestId('setup-distance').locator('option')).toHaveText(['1000m']);
  await page.getByTestId('setup-quality').selectOption('low');
  await page.getByTestId('setup-weather').selectOption('rain');
  await page.getByTestId('setup-start').click();
  await expect(page.getByTestId('race-canvas')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('result-table')).toBeVisible({ timeout: 180_000 });
  expect(realErrors(errors)).toEqual([]);
});
