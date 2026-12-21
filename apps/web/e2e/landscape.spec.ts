import { expect, test } from '@playwright/test';

test('a campaign on the landscape becomes a question', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('landscape')).toHaveAttribute('data-week', 'after');
  const pin = page.locator('[data-testid=landscape-pin][data-campaign=cmp_007]');
  await expect(pin).toContainText('−49.2%');
  await pin.click();
  await expect(page.getByTestId('question-input')).toHaveValue('Why did ROAS drop for cmp_007 (Tile Tide US) last week?');
  await expect(page.getByTestId('question-input')).toBeFocused();
});

test('the question box and the sample answer work while the API is unreachable', async ({ page }) => {
  await page.route('**/api/**', (route) => route.abort());
  await page.goto('/');
  await page.getByTestId('question-input').fill('Why did ROAS drop?');
  await page.getByTestId('open-sample').click();
  await expect(page.getByTestId('sample-note')).toContainText('This is a sample');
  await expect(page.getByTestId('finding-row')).toHaveCount(2);
  await page.reload();
  await expect(page.getByTestId('trace-step')).toHaveCount(5);
});

test('works on a small phone, by keyboard and without motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto('/');
  const before = page.getByTestId('week-before');
  await expect(page.getByTestId('landscape')).toHaveAttribute('data-week', 'after');
  await before.focus();
  await page.keyboard.press('Enter');
  await expect(before).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-campaign=cmp_012]').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('question-input')).toHaveValue(/cmp_012/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.goto('/#/sample');
  await expect(page.getByTestId('finding-row')).toHaveCount(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});
