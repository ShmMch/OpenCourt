import { expect, test, type Page } from '@playwright/test';
import { cookieFor } from './prepare.mjs';

let problems: string[];
test.beforeEach(async ({ page }) => {
  problems = [];
  page.on('pageerror', e => problems.push('error: ' + e.message));
  page.on('console', m => { if (/Content Security Policy/i.test(m.text())) problems.push('csp: ' + m.text()); });
  await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
});
test.afterEach(async ({ page }) => {
  expect(problems).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});
const as = (page: Page, project: string, who: string) => page.context().addCookies([
  { name: 'better-auth.session_token', value: encodeURIComponent(cookieFor(`token-${project}-${who}`)), url: 'http://localhost:8787', httpOnly: true, sameSite: 'Lax' }]);

test('signed-out visitor is sent to Google', async ({ page }) => {
  await page.route('https://accounts.google.com/**', r => r.fulfill({ status: 200, contentType: 'text/html', body: 'google' }));
  await page.goto('/account');
  await page.getByRole('button', { name: 'כניסה עם Google' }).click();
  await page.waitForURL(/accounts\.google\.com/);
  expect(new URL(page.url()).searchParams.get('redirect_uri')).toBe('http://localhost:8787/api/auth/callback/google');
});

test('new member confirms her age and waits; sign-out works', async ({ page }, info) => {
  await as(page, info.project.name, 'new');
  await page.goto('/account');
  await page.getByRole('button', { name: 'שליחה לאישור' }).click();
  await expect(page.locator('form [role=alert]')).toContainText('מגיל 18');
  await page.getByLabel('אני בת 18').check();
  await page.getByLabel('טלפון נייד').fill('050-0000001');
  await page.getByRole('button', { name: 'שליחה לאישור' }).click();
  await expect(page.locator('.pill')).toHaveText('ממתינה לאישור');
  await page.getByRole('button', { name: 'יציאה' }).click();
  await expect(page.getByRole('button', { name: 'כניסה עם Google' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'כניסה עם Google' })).toBeVisible();
});

test('administrator searches, approves, adds a note and sees the log', async ({ page }, info) => {
  const name = `ממתינה ${info.project.name}`;
  await as(page, info.project.name, 'super');
  await page.goto('/admin');
  await page.getByLabel('חיפוש לפי שם, אימייל או טלפון').fill(name);
  await expect(page.locator('.people li')).toHaveCount(1);
  await page.locator('.people button').click();
  const sheet = page.locator('dialog');
  await sheet.getByRole('button', { name: 'אישור', exact: true }).click();
  await expect(sheet.locator('.pill')).toHaveText('פעילה');
  await sheet.getByLabel('הערה חדשה').fill('<b>הערה</b> לבדיקה');
  await sheet.getByRole('button', { name: 'הוספת הערה' }).click();
  await expect(sheet.locator('.log li')).toContainText('<b>הערה</b> לבדיקה');
  await sheet.getByRole('button', { name: 'סגירה' }).click();
  await page.getByRole('tab', { name: 'יומן פעולות' }).click();
  await expect(page.locator('#panel .log')).toContainText(`שינוי סטטוס · ${name}`);
});

test('moderator can review but sees no contact details', async ({ page }, info) => {
  await as(page, info.project.name, 'moderator');
  await page.goto('/admin');
  await page.getByLabel('חיפוש לפי שם').fill(`חברה ${info.project.name}`);
  await page.locator('.people button').first().click();
  await expect(page.locator('dialog')).not.toContainText('example.test');
  await expect(page.locator('dialog').getByRole('button', { name: 'השעיה' })).toHaveCount(0);
  await page.locator('dialog').getByRole('button', { name: 'סגירה' }).click();
  await expect(page.getByRole('tab')).toHaveCount(1);
});

test('member is kept out of the administration area', async ({ page }, info) => {
  await as(page, info.project.name, 'member');
  await page.goto('/admin');
  await expect(page.getByRole('alert')).toHaveText('הדף הזה פתוח למנהלות בלבד.');
});

test('production without account settings says so', async ({ page }) => {
  await page.goto('http://localhost:8788/account');
  await expect(page.locator('h2')).toHaveText('החשבונות עוד לא נפתחו');
});
