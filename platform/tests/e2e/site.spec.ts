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
  await expect(page.locator('.game-card')).not.toHaveCount(0);
  for (const tab of ['how', 'rules', 'faq', 'blog']) {
    await page.locator(`#tab-${tab}`).click();
    await expect(page.locator(`#${tab}`)).toBeVisible();
    const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(extra, tab).toBeLessThanOrEqual(0);
  }
});

test('a link to a post stays on the post when the games load late', async ({ page }) => {
  await page.route('**/api/games/exec', async r => { await new Promise(ok => setTimeout(ok, 1500)); await r.continue(); });
  await page.goto('/#post-builtin-2');
  await expect(page.locator('#a-title')).toBeInViewport();
  await expect(page.locator('.game-card').first()).toBeAttached();
  await page.waitForTimeout(1200);
  await expect(page.locator('#a-title')).toBeInViewport();
});

test('blog posts and FAQ render', async ({ page }) => {
  await page.goto('/#blog');
  await expect(page.locator('.post-card')).not.toHaveCount(0); // the number of posts is content, not behaviour
  await page.locator('.post-card button').first().click();
  await expect(page.locator('#a-title')).toContainText('כדורסל');
  await page.locator('#tab-faq').click();
  await expect(page.locator('#faq-list details')).not.toHaveCount(0);
});

async function signUp(page: import('@playwright/test').Page, card: import('@playwright/test').Locator, name: string) {
  await card.locator('button.g-cta').click();
  const dlg = page.locator('dialog');
  await dlg.locator('#d-name').fill(name);
  await dlg.locator('#d-phone').fill('123');
  await dlg.locator('#d-consent').check();
  await dlg.locator('button[type=submit]').click();
  await expect(dlg.locator('[role=alert]')).toContainText('מספר נייד');
  await dlg.locator('#d-phone').fill('050-0000000');
  await dlg.locator('button[type=submit]').click();
  await expect(dlg).toBeHidden();
}

test('sign up, survive a reload, cancel', async ({ page }, info) => {
  await page.goto('/');
  const card = page.locator('.game-card').first();
  await signUp(page, card, `בודקת ${info.project.name}`);
  await expect(card).toContainText('נרשמת למשחק');
  await page.reload();
  await expect(card.locator('.g-cancel')).toBeVisible();
  await card.locator('.g-cancel').click();
  await expect(card.locator('button.g-cta')).toHaveText('להרשמה');
});

test('a full game leads to the waiting list', async ({ page }, info) => {
  await page.goto('/');
  const card = page.locator('.game-card').nth(1);
  await signUp(page, card, `בודקת ${info.project.name}`);
  await expect(card).toContainText('את ברשימת ההמתנה');
});

test('before the general opening the card says that pass holders can register', async ({ page }) => {
  await page.goto('/');
  const card = page.locator('.game-card').nth(2);
  await expect(card).toContainText('פתוח כעת לבעלות מנוי');
  await expect(card).toContainText('הרישום הרגיל ייפתח ב');
  await expect(card.locator('button.g-cta')).toHaveCount(0);
});

test('tracks page explains the three tracks and fits the screen', async ({ page }) => {
  await page.goto('/tracks');
  await expect(page.locator('.tracks .card')).toHaveCount(3);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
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

test('football card measures demand: join, reload, leave', async ({ page }, info) => {
  await page.goto('/');
  const card = page.locator('#football');
  await card.getByRole('button', { name: 'אני בעניין!' }).click();
  await card.getByLabel('שם').fill(`כדורגלנית ${info.project.name}`);
  await card.getByRole('button', { name: 'שליחה' }).click();
  await expect(card.getByRole('alert')).toContainText('מספר נייד');
  await card.screenshot({ path: `test-results/football-form-${info.project.name}.png` });
  await card.getByLabel('טלפון נייד').fill('050-0000000');
  await card.getByRole('button', { name: 'שליחה' }).click();
  await expect(card).toContainText('נרשמת');
  await expect(card.locator('#fb-count')).toContainText('בעניין');
  await page.reload();
  await expect(card).toContainText('נרשמת');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await card.getByRole('button', { name: 'להסרה מהרשימה' }).click();
  await expect(card.getByRole('button', { name: 'אני בעניין!' })).toBeVisible();
  await card.screenshot({ path: `test-results/football-${info.project.name}.png` });
});

test('the robot check runs inside the security policy and its token is sent once', async ({ page }) => {
  const sent: string[] = [], blocked: string[] = [];
  page.on('console', m => { if (/Content.Security.Policy/i.test(m.text())) blocked.push(m.text()); });
  // A stand-in for Cloudflare's script: each render or reset gives a new token.
  await page.route('https://challenges.cloudflare.com/**', r => r.fulfill({ contentType: 'text/javascript',
    body: 'let n=0,o;window.turnstile={render(b,x){o=x;setTimeout(()=>o.callback(x.action+x.sitekey+ ++n),300);return "w"},reset(){setTimeout(()=>o.callback(o.action+o.sitekey+ ++n),300)}};' }));
  await page.route('**/api/games/exec', async r => {
    const b = r.request().postDataJSON();
    if (b.action === 'signup') { sent.push(b.turnstile); return r.fulfill({ json: { ok: false, message: 'נסי שוב' } }); }
    const res = await r.fetch();
    return r.fulfill({ response: res, json: { ...(await res.json()), turnstile: 'KEY' } });
  });
  await page.goto('/');
  await page.locator('button.g-cta').first().click();
  await page.getByLabel('שם', { exact: true }).fill('שחקנית');
  await page.getByLabel('מספר טלפון נייד').fill('050-0000000');
  await page.locator('#d-consent').check();
  for (let i = 1; i <= 2; i++) { await page.getByRole('button', { name: 'אישור והרשמה' }).click(); await expect.poll(() => sent.length).toBe(i); await expect(page.getByRole('button', { name: 'אישור והרשמה' })).toBeEnabled(); }
  expect(sent).toEqual(['signupKEY1', 'signupKEY2']);
  expect(blocked).toEqual([]);
});

test('the account link at the top is visible, clear of the floating button, and works', async ({ page }, info) => {
  await page.goto('/');
  const link = page.locator('#top-account');
  await expect(link).toBeVisible();
  // The longest text that the floating button can have.
  await page.locator('#fab > :last-child').evaluate(n => { n.textContent = 'ברשימת ההמתנה · מקום 12'; });
  const a = (await link.boundingBox())!, b = (await page.locator('#fab').boundingBox())!;
  expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true);
  await page.screenshot({ path: `test-results/top-${info.project.name}.png` });
  await link.click();
  await expect(page).toHaveURL(/\/account$/);
});

test('when the robot check needs a tick, the form says so at once and then continues', async ({ page }) => {
  const sent: string[] = [];
  await page.route('https://challenges.cloudflare.com/**', r => r.fulfill({ contentType: 'text/javascript',
    body: 'window.turnstile={render(b,x){const c=document.createElement("button");c.type="button";c.textContent="tick";c.onclick=()=>x.callback("T");b.append(c);setTimeout(()=>x["before-interactive-callback"](),200);return "w"},reset(){}};' }));
  await page.route('**/api/games/exec', async r => {
    const b = r.request().postDataJSON();
    if (b.action === 'signup') { sent.push(b.turnstile); return r.fulfill({ json: { ok: false, message: 'נסי שוב' } }); }
    const res = await r.fetch();
    return r.fulfill({ response: res, json: { ...(await res.json()), turnstile: 'KEY' } });
  });
  await page.goto('/');
  await page.locator('button.g-cta').first().click();
  await page.getByLabel('שם', { exact: true }).fill('שחקנית');
  await page.getByLabel('מספר טלפון נייד').fill('050-0000000');
  await page.locator('#d-consent').check();
  const go = page.getByRole('button', { name: 'אישור והרשמה' });
  await go.click();
  await expect(page.locator('dialog .g-msg')).toContainText('סמני את התיבה', { timeout: 3000 });
  expect(sent).toEqual([]);
  await page.getByRole('button', { name: 'tick' }).click();
  await go.click();
  await expect.poll(() => sent).toEqual(['T']);
});
