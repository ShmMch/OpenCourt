import { expect, test } from '@playwright/test';

// The production build with Google replaced by a fake answer: no test ever contacts the real sheet.
test('production build talks to the sign-up service within its security policy', async ({ page }) => {
  const csp: string[] = [];
  const calls: string[] = [];
  page.on('console', m => { if (/Content Security Policy/i.test(m.text())) csp.push(m.text()); });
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
  expect(csp).toEqual([]);
  expect((await page.request.get('http://localhost:8788/api/demo/exec')).status()).toBe(404);
  expect((await page.request.get('http://localhost:8788/')).headers()['x-robots-tag']).toBeUndefined();
});
