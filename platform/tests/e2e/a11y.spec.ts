import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { cookieFor } from './prepare.mjs';

const check = async (page: Page, where: string) => {
  await page.waitForTimeout(250); // colour transitions
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect.soft(violations.map(v => `${where}: ${v.id} ${v.nodes.slice(0, 3).map(n => n.target.join(' ')).join(' | ')}`)).toEqual([]);
};
test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
});

test('public pages have no detectable accessibility problems', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.game-card')).not.toHaveCount(0);
  await expect(page.locator('#football')).toBeVisible();
  for (const t of ['איך זה עובד', 'כללי הקהילה', 'שאלות ותשובות', 'בלוג']) { await page.getByRole('tab', { name: t }).click(); await check(page, t); }
  await page.locator('button.g-cta').first().click();
  await check(page, 'sign-up dialog');
  for (const url of ['/tracks', '/account', '/nothing-here']) { await page.goto(url); await check(page, url); }
});

test('account and administration have no detectable accessibility problems', async ({ page }, info) => {
  await page.context().addCookies([{ name: 'better-auth.session_token', value: encodeURIComponent(cookieFor(`token-${info.project.name}-super`)), url: 'http://localhost:8787', httpOnly: true, sameSite: 'Lax' }]);
  await page.goto('/account');
  await expect(page.locator('.log').first()).toBeVisible();
  await check(page, 'account');
  await page.goto('/admin');
  const tabs = page.getByRole('tab');
  await expect(tabs).toHaveCount(8);
  for (const name of await tabs.allTextContents()) {
    await tabs.filter({ hasText: name }).first().click();
    await expect(page.locator('#panel > .app-main')).not.toBeEmpty();
    await page.waitForLoadState('networkidle');
    await check(page, name);
    await expect(page.locator('#panel'), name).not.toContainText(/null|undefined|NaN/); // an empty value shown as a word
  }
  await tabs.filter({ hasText: 'תוכן האתר' }).click();
  await page.getByLabel('מה לערוך').selectOption('posts');
  await page.getByRole('button', { name: 'פוסט חדש' }).click();
  await page.getByRole('button', { name: '+ כותרת ביניים' }).click();
  await page.getByRole('button', { name: '+ רשימה' }).click();
  await check(page, 'post editor');
});
