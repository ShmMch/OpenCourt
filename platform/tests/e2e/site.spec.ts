import { expect, test } from '@playwright/test';

let problems: string[];
test.beforeEach(async ({ page }) => {
  problems = [];
  page.on('pageerror', e => problems.push('error: ' + e.message));
  page.on('console', m => { if (/Content Security Policy/i.test(m.text())) problems.push('csp: ' + m.text()); });
  page.on('request', r => { if (/script\.google/.test(r.url())) problems.push('live service: ' + r.url()); });
  // Keep the tests independent of the network. The system Hebrew font is used instead.
  await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
});
test.afterEach(() => expect(problems).toEqual([]));

test('page is Hebrew, right-to-left and never scrolls sideways', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('html')).toHaveAttribute('lang', 'he');
  await expect(page.locator('.game-card')).toHaveCount(3);
  for (const tab of ['how', 'rules', 'faq', 'blog']) {
    await page.locator(`#tab-${tab}`).click();
    await expect(page.locator(`#${tab}`)).toBeVisible();
    const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(extra, tab).toBeLessThanOrEqual(0);
  }
});

test('blog posts and FAQ render', async ({ page }) => {
  await page.goto('/#blog');
  await expect(page.locator('.post-card')).not.toHaveCount(0); // the number of posts is content, not behaviour
  await page.locator('.post-card button').first().click();
  await expect(page.locator('#a-title')).toContainText('כדורסל');
  await page.locator('#tab-faq').click();
  await expect(page.locator('#faq-list details')).not.toHaveCount(0);
});

async function signUp(page: import('@playwright/test').Page, card: import('@playwright/test').Locator) {
  await card.locator('button.g-cta').click();
  const dlg = page.locator('dialog');
  await dlg.locator('#d-name').fill('שחקנית בדיקה');
  await dlg.locator('#d-phone').fill('123');
  await dlg.locator('#d-consent').check();
  await dlg.locator('button[type=submit]').click();
  await expect(dlg.locator('[role=alert]')).toContainText('מספר נייד');
  await dlg.locator('#d-phone').fill('050-0000000');
  await dlg.locator('button[type=submit]').click();
  await expect(dlg).toBeHidden();
}

test('sign up, survive a reload, cancel', async ({ page }) => {
  await page.goto('/');
  const card = page.locator('.game-card').first();
  await signUp(page, card);
  await expect(card).toContainText('נרשמת למשחק');
  await page.reload();
  await expect(card.locator('.g-cancel')).toBeVisible();
  await card.locator('.g-cancel').click();
  await expect(card.locator('button.g-cta')).toHaveText('להרשמה');
});

test('a full game leads to the waiting list', async ({ page }) => {
  await page.goto('/');
  const card = page.locator('.game-card').nth(1);
  await signUp(page, card);
  await expect(card).toContainText('את ברשימת ההמתנה');
});

test('unknown page gives the Hebrew 404, API stays JSON', async ({ page, request }) => {
  const r = await page.goto('/no-such-page');
  expect(r?.status()).toBe(404);
  await expect(page.locator('h1')).toHaveText('הדף לא נמצא');
  const api = await request.get('/api/nope');
  expect(api.status()).toBe(404);
  expect(api.headers()['content-type']).toContain('application/json');
});

test('security headers are sent with the page', async ({ request }) => {
  const h = (await request.get('/')).headers();
  expect(h['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(h['x-content-type-options']).toBe('nosniff');
  expect(h['x-robots-tag']).toBe('noindex');
});
