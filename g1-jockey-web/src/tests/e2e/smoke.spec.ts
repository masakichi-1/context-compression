import { expect, test } from '@playwright/test';

test.describe('Phase 1 dev physics view', () => {
  test('loads data, runs solo simulations and reacts to input', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'G1 JOCKEY WEB' })).toBeVisible();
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

  for (const vp of [
    { name: 'phone', width: 375, height: 812 },
    { name: 'desktop', width: 1440, height: 900 },
  ]) {
    test(`layout has no horizontal page overflow (${vp.name})`, async ({ page }, info) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/');
      await expect(page.getByTestId('results-table')).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
      await page.screenshot({ path: info.outputPath(`physics-lab-${vp.name}.png`), fullPage: true });
    });
  }
});
