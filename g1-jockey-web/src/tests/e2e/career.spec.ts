import { expect, test, type Page } from '@playwright/test';

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}
const realErrors = (e: string[]) => e.filter((x) => !/GPU stall|GL Driver Message|WebGL/i.test(x));

/**
 * spec §16-5: ゲーム起動 → 新規キャリア作成 → レース選択 → 騎乗 → ゴール → 結果確認 → セーブ → 再ロード
 */
test('career: new career → ride an offer live → result → next week → reload → continue from the save', async ({ page }) => {
  test.setTimeout(420_000);
  const errors = collectErrors(page);
  await page.goto('/?speed=4&quality=low');
  await page.getByTestId('to-career-mode').click();
  await page.getByTestId('career-name').fill('テスト騎手');
  await page.getByTestId('career-new').click();
  await expect(page.getByTestId('career-week')).toHaveText('2026年 1週');
  await expect(page.getByTestId('save-status')).toContainText('保存');

  // accept the first offer and ride it live
  const offer = page.getByTestId('offer').first();
  await expect(offer).toBeVisible();
  await offer.getByTestId('offer-accept').click();
  await offer.getByTestId('ride-live').click();
  await expect(page.getByTestId('hud')).toContainText('番手', { timeout: 30_000 });
  await expect(page.getByText(/調教師の指示/)).toBeVisible();
  await page.keyboard.down('ArrowUp');
  await page.waitForTimeout(1500);
  await page.keyboard.up('ArrowUp');

  await expect(page.getByRole('heading', { name: 'レース結果' })).toBeVisible({ timeout: 360_000 });
  await expect(page.getByTestId('career-outcome')).toContainText('調教師の信頼');
  await expect(page.getByTestId('evaluation')).toBeVisible();
  await page.getByTestId('to-career').click();
  await expect(page.getByTestId('career-record')).toContainText('1戦');

  // any other offers: おまかせ for accepted ones, then next week (declines the rest)
  const accept = page.getByTestId('offer-accept').first();
  if (await accept.isVisible()) {
    await accept.click();
    await page.getByTestId('ride-auto').first().click();
    await expect(page.getByTestId('career-record')).toContainText('2戦', { timeout: 60_000 });
  }
  const record = await page.getByTestId('career-record').textContent();
  await page.getByTestId('next-week').click();
  await expect(page.getByTestId('career-week')).toHaveText('2026年 2週', { timeout: 30_000 });
  await expect(page.getByTestId('save-status')).toContainText('2週');

  // reload the page: the career comes back from IndexedDB
  await page.reload();
  await page.getByTestId('to-career-mode').click();
  await page.getByTestId('career-continue').click();
  await expect(page.getByTestId('career-week')).toHaveText('2026年 2週');
  await expect(page.getByTestId('career-record')).toHaveText(record!);
  await expect(page.getByTestId('achievements')).toContainText('初騎乗');
  expect(realErrors(errors)).toEqual([]);
});

/** Phase 8-3: the player's 勝負服 are edited in the career and kept in the save. */
test('career: change the player silks → saved → still there after a reload', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/?quality=low');
  await page.getByTestId('to-career-mode').click();
  await page.getByTestId('career-name').fill('勝負服テスト');
  await page.getByTestId('career-new').click();
  await expect(page.getByTestId('career-week')).toHaveText('2026年 1週');
  await page.getByTestId('silks-edit').click();
  await page.getByTestId('silks-body').selectOption('#00843d');
  await page.getByTestId('silks-bodyPattern').selectOption('cross');
  await page.getByTestId('silks-bodyPatternColor').selectOption('#ffffff');
  await page.getByTestId('silks-cap').selectOption('#ffd100');
  await page.getByTestId('silks-save').click();
  await expect(page.getByTestId('silks-editor')).toHaveCount(0);
  await expect(page.getByTestId('save-status')).toContainText('保存');
  await page.reload();
  await page.getByTestId('to-career-mode').click();
  await page.getByTestId('career-continue').click();
  await expect(page.getByTestId('career-week')).toHaveText('2026年 1週');
  await page.getByTestId('silks-edit').click();
  await expect(page.getByTestId('silks-body')).toHaveValue('#00843d');
  await expect(page.getByTestId('silks-bodyPattern')).toHaveValue('cross');
  await expect(page.getByTestId('silks-cap')).toHaveValue('#ffd100');
  expect(realErrors(errors)).toEqual([]);
});
