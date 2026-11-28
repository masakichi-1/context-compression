import { expect, test } from '@playwright/test';

/** Phase 10-C: the world screen builds a historical world, runs 2000 and shows the real GI winners. */
test('world: historical mode → run 2000 → GI winners as history → saved and reloaded', async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.getByTestId('to-world').click();
  await expect(page.getByTestId('world-status')).toContainText('まだありません', { timeout: 30_000 });
  await page.getByTestId('world-new').click();
  await expect(page.getByTestId('world-run-1')).toBeEnabled({ timeout: 120_000 });
  await page.getByTestId('world-run-1').click();
  const g1 = page.getByTestId('world-g1');
  await expect(g1).toBeVisible({ timeout: 120_000 });
  await expect(g1.locator('tr', { hasText: '天皇賞(春)' })).toContainText('テイエムオペラオー');
  await expect(g1.locator('tr', { hasText: '有馬記念' })).toContainText('テイエムオペラオー');
  await expect(page.getByTestId('world-status')).toContainText('保存済み', { timeout: 60_000 });
  // the IF world is a separate one
  await page.getByTestId('world-mode-if').click();
  await expect(page.getByTestId('world-status')).toContainText('まだありません', { timeout: 30_000 });
  // back to the historical world after a reload
  await page.reload();
  await page.getByTestId('to-world').click();
  await expect(page.getByTestId('world-status')).toContainText('2000年まで', { timeout: 60_000 });
  expect(errors).toEqual([]);
});
