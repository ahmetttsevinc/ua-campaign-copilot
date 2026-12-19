import { expect, test } from '@playwright/test';

test('mobile source controls and the composer work without motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto('/');
  const source = page.getByRole('button', { name: 'Attribution', exact: true });
  await source.focus();
  await page.keyboard.press('Enter');
  await expect(source).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(source).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('.hero canvas')).toHaveCount(0);
  expect(await page.locator('.hero img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(300);
  await page.getByRole('button', { name: 'Data sources' }).click();
  await page.getByRole('button', { name: /Fraud vendor/ }).click();
  await expect(page.locator('figcaption')).toContainText('Fraud signals');
  await page.getByTestId('example-question-1').click();
  await expect(page.getByTestId('question-input')).toHaveValue(/cmp_007/);
  await page.getByTestId('new-question').click();
  await expect(page.getByTestId('question-input')).toHaveValue('');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});
