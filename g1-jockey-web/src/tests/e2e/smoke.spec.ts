import { expect, test, type Page } from '@playwright/test';

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

async function openDev(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: '開発用ツール' }).click();
}

test.describe('dev view', () => {
  test('plan comparison: loads data, runs solo simulations and reacts to input @compat', async ({ page }) => {
    const errors = collectErrors(page);
    await openDev(page);
    await expect(page.getByRole('heading', { name: 'G1 JOCKEY WEB' })).toBeVisible();
    await page.getByRole('tab', { name: /物理プラン比較/ }).click();
    const table = page.getByTestId('results-table');
    await expect(table.locator('tbody tr')).toHaveCount(3);
    const timeCell = table.locator('tbody tr').first().locator('td').nth(3);
    const t2000 = await timeCell.textContent();
    expect(t2000).toMatch(/^\d:\d\d\.\d\d$/);
    await page.getByTestId('distance-select').selectOption('1200');
    await expect(timeCell).not.toHaveText(t2000!);
    expect(await timeCell.textContent()).toMatch(/^1:\d\d\.\d\d$/);
    await page.getByRole('button', { name: '＋ プラン追加' }).click();
    await expect(table.locator('tbody tr')).toHaveCount(4);
    expect(errors).toEqual([]);
  });

  test('ride test: runs in real time and responds to keyboard and touch buttons @compat', async ({ page }) => {
    const errors = collectErrors(page);
    await openDev(page);
    await page.getByRole('tab', { name: '単走テスト' }).click();
    await page.getByTestId('ride-start').click();
    const hud = page.getByTestId('ride-hud');
    await expect(hud).toBeVisible();
    await expect(hud).toContainText('km/h');
    // time advances
    await page.waitForTimeout(1500);
    const remaining1 = Number((await hud.getByText(/ m$/).textContent())!.replace(/\D/g, ''));
    expect(remaining1).toBeLessThan(2000);
    // keyboard push + touch-button restrain do not throw and the sim keeps running
    await page.keyboard.down('ArrowUp');
    await page.waitForTimeout(500);
    await page.keyboard.up('ArrowUp');
    const btn = page.getByRole('button', { name: '抑える' });
    await btn.dispatchEvent('pointerdown', { pointerId: 1 });
    await page.waitForTimeout(300);
    await btn.dispatchEvent('pointerup', { pointerId: 1 });
    await page.keyboard.press('Space');
    await page.keyboard.press('KeyE');
    const remaining2 = Number((await hud.getByText(/ m$/).textContent())!.replace(/\D/g, ''));
    expect(remaining2).toBeLessThan(remaining1);
    await expect(hud).toContainText(/非常に良好|良好|普通|やや掛かり気味|掛かり|制御困難/);
    expect(errors).toEqual([]);
  });

  test('3D race: WebGL renders the race, cameras switch, controls work', async ({ page }, info) => {
    // Headless Chromium has no GPU: WebGL runs in software, so frames and screenshots are slow.
    test.setTimeout(120_000);
    const errors = collectErrors(page);
    await openDev(page);
    await page.getByLabel('画質').selectOption('low');
    await page.getByTestId('race3d-start').click();
    const hud = page.getByTestId('race3d-hud');
    await expect(hud).toContainText('番手', { timeout: 15_000 });
    await page.waitForTimeout(2500);
    const canvas = page.getByTestId('race3d-canvas');
    const shots: number[] = [];
    for (const key of ['1', '2', '3', '4', '5', '6', '7', '8']) {
      await page.keyboard.press(key);
      await page.waitForTimeout(900);
      const t0 = Date.now();
      const png = await canvas.screenshot();
      shots.push(png.length);
      console.log(`camera ${key}: screenshot ${png.length} bytes in ${Date.now() - t0} ms`);
      if (key === '1' || key === '2' || key === '6') await canvas.screenshot({ path: info.outputPath(`race3d-cam${key}.png`) });
    }
    // A blank or single-colour canvas compresses to a tiny PNG; a rendered scene does not.
    expect(Math.min(...shots)).toBeGreaterThan(15_000);
    await expect(page.getByRole('button', { name: /騎手視点/ })).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByRole('button', { name: /リプレイ/ })).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.down('ArrowUp');
    await page.waitForTimeout(500);
    await page.keyboard.up('ArrowUp');
    await expect(page.getByTestId('race3d-perf')).toContainText('fps');
    console.log('perf readout:', await page.getByTestId('race3d-perf').textContent());
    expect(errors.filter((e) => !/GPU stall|GL Driver Message|WebGL/i.test(e))).toEqual([]);
  });

  test('18-horse race: spectate a full race to the result table', async ({ page }) => {
    test.setTimeout(90_000);
    const errors = collectErrors(page);
    await openDev(page);
    await page.getByRole('tab', { name: /18頭レース/ }).click();
    await page.getByText('レース条件').click();
    await page.getByTestId('distance-select').selectOption('1000');
    await page.getByLabel('AIのみ（観戦）').check();
    await page.getByLabel('速度').selectOption('4');
    await page.getByTestId('race-start').click();
    await expect(page.getByTestId('race-hud')).toContainText('番手');
    const table = page.getByTestId('race-result');
    await expect(table).toBeVisible({ timeout: 60_000 });
    await expect(table.locator('tbody tr')).toHaveCount(18);
    expect(errors).toEqual([]);
  });

  test('18-horse race: the player horse responds to controls', async ({ page }) => {
    const errors = collectErrors(page);
    await openDev(page);
    await page.getByRole('tab', { name: /18頭レース/ }).click();
    await page.getByTestId('race-start').click();
    const hud = page.getByTestId('race-hud');
    await expect(hud).toContainText('折り合い');
    await page.keyboard.down('ArrowDown');
    await page.waitForTimeout(800);
    await page.keyboard.up('ArrowDown');
    await page.keyboard.press('ArrowRight');
    await expect(hud).toContainText(/開いている|塞がれている/);
    expect(errors).toEqual([]);
  });

  for (const vp of [
    { name: 'phone', width: 375, height: 812 },
    { name: 'desktop', width: 1440, height: 900 },
  ]) {
    test(`layout has no horizontal page overflow (${vp.name})`, async ({ page }, info) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await openDev(page);
      // headless Chromium has no GPU (software WebGL): like the other 3D tests, render at 低
      await page.getByLabel('画質').selectOption('low');
      await page.getByTestId('race3d-start').click();
      await expect(page.getByTestId('race3d-hud')).toBeVisible({ timeout: 15_000 });
      await page.waitForTimeout(800);
      let overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
      await page.screenshot({ path: info.outputPath(`race-${vp.name}.png`), fullPage: true });
      await page.getByRole('tab', { name: /物理プラン比較/ }).click();
      await expect(page.getByTestId('results-table')).toBeVisible();
      overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
    });
  }
});
