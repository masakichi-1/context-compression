import { expect, test, type Page } from '@playwright/test';

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

test.describe('dev view', () => {
  test('plan comparison: loads data, runs solo simulations and reacts to input', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/');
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

  test('ride test: runs in real time and responds to keyboard and touch buttons', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/');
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

  for (const vp of [
    { name: 'phone', width: 375, height: 812 },
    { name: 'desktop', width: 1440, height: 900 },
  ]) {
    test(`layout has no horizontal page overflow (${vp.name})`, async ({ page }, info) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/');
      await page.getByTestId('ride-start').click();
      await expect(page.getByTestId('ride-hud')).toBeVisible();
      await page.waitForTimeout(800);
      let overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
      await page.screenshot({ path: info.outputPath(`ride-${vp.name}.png`), fullPage: true });
      await page.getByRole('tab', { name: /物理プラン比較/ }).click();
      await expect(page.getByTestId('results-table')).toBeVisible();
      overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
    });
  }
});
