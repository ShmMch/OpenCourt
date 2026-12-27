import { expect, test } from '@playwright/test';

// The site as GitHub Pages serves it today, with Google replaced by a fake answer: no test ever contacts the real sheet.
test('the live GitHub Pages copy still works with the Google service', async ({ page }) => {
  const calls: string[] = [];
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  await page.route(/script\.google(usercontent)?\.com/, r => {
    calls.push(r.request().url());
    return r.fulfill({
      status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ ok: true, games: [{ key: 'k', title: 'משחק מדומה', when: new Date(Date.now() + 5 * 3600e3).toISOString(), max: 12, count: 3, waiting: 0 }] })
    });
  });
  await page.goto('http://localhost:8788/');
  await expect(page.locator('.game-card h3')).toHaveText('משחק מדומה');
  expect(calls).toHaveLength(1); // the early request from the inline script is allowed and reused
  await expect(page.locator('#football')).toBeHidden(); // no server of ours to count with yet
  await expect(page.locator('#notices')).toBeHidden();
  await expect(page.locator('#own-links')).toBeHidden();
  await expect(page.locator('#top-account')).toBeHidden();
  for (const n of await page.locator('.own-note').all()) await expect(n).toBeHidden();
  await page.getByRole('button', { name: 'להרשמה', exact: true }).click(); // the dialog opens without the robot check
  await expect(page.getByLabel('מספר טלפון נייד')).toBeVisible();
  expect(errors).toEqual([]);
  expect(calls.every(u => u.startsWith('https://script.google.com/'))).toBe(true);
});
