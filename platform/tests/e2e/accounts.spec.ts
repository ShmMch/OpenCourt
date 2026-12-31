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
  await page.getByRole('tab', { name: 'חברות' }).click();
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
  await page.getByRole('tab', { name: 'חברות' }).click();
  await page.getByLabel('חיפוש לפי שם').fill(`חברה ${info.project.name}`);
  await page.locator('.people button').first().click();
  await expect(page.locator('dialog')).not.toContainText('example.test');
  await expect(page.locator('dialog').getByRole('button', { name: 'השעיה' })).toHaveCount(0);
  await page.locator('dialog').getByRole('button', { name: 'סגירה' }).click();
  await expect(page.getByRole('tab')).toHaveCount(2); // games and members, no log
});

test('member is kept out of the administration area', async ({ page }, info) => {
  await as(page, info.project.name, 'member');
  await page.goto('/admin');
  await expect(page.getByRole('alert')).toHaveText('הדף הזה פתוח למנהלות בלבד.');
});

test('without account settings the page says so', async ({ page }) => {
  await page.route('**/api/me', r => r.fulfill({ status: 503, json: { ok: false, code: 'accounts_off' } }));
  await page.goto('/account');
  await expect(page.locator('h2')).toHaveText('החשבונות עוד לא נפתחו');
});

test('administrator opens a pass and the member registers before everyone else', async ({ browser }, info) => {
  const p = info.project.name, use = info.project.use as object;
  const admin = await (await browser.newContext(use)).newPage(), member = await (await browser.newContext(use)).newPage();
  for (const x of [admin, member]) { await x.route(/fonts\.(googleapis|gstatic)\.com/, r => r.fulfill({ status: 200, contentType: 'text/css', body: '' })); x.on('dialog', d => d.accept()); }
  await as(admin, p, 'super'); await as(member, p, 'member');

  await member.goto('/account');
  const game = member.locator('.log li').filter({ hasText: 'משחק לבעלות מנוי' }).first();
  await expect(game).toContainText('ההרשמה שלך תיפתח');

  await admin.goto('/admin');
  await admin.getByRole('tab', { name: 'חברות' }).click();
  await admin.getByLabel('חיפוש לפי שם, אימייל או טלפון').fill(`חברה ${p}`);
  await expect(admin.locator('.people li')).toHaveCount(1);
  await admin.locator('.people button').click();
  await admin.getByLabel('התשלום התקבל').check();
  await admin.getByRole('button', { name: 'פתיחת כרטיסייה' }).click();
  await expect(admin.locator('dialog')).toContainText('נותרו 8 מתוך 8');

  await member.reload();
  await game.getByRole('button', { name: 'להרשמה' }).click();
  await expect(game.locator('.msg')).toContainText('לאשר את ההצהרה');
  await game.getByRole('checkbox').check();
  await game.getByRole('button', { name: 'להרשמה' }).click();
  await expect(game).toContainText('רשומה');
  await expect(member.locator('#main')).toContainText('נותרו 7 מתוך 8');
  await game.getByRole('button', { name: 'ביטול ההרשמה' }).click();
  await expect(member.locator('#main')).toContainText('נותרו 8 מתוך 8');
  expect(await member.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test('administrator creates, publishes, fills, copies and cancels a game', async ({ page }, info) => {
  const title = `משחק חדש ${info.project.name}`;
  page.on('dialog', d => d.accept());
  await as(page, info.project.name, 'super');
  await page.goto('/admin');
  await page.getByRole('button', { name: 'משחק חדש', exact: true }).click();
  await page.getByLabel('שם המשחק').fill(title);
  await page.getByRole('button', { name: 'שמירה כטיוטה' }).click();
  await expect(page.locator('form .msg')).toContainText('תאריך');
  await page.getByLabel('תאריך ושעה').fill('2030-01-06T20:00');
  await page.getByRole('button', { name: 'שמירה כטיוטה' }).click();
  await expect(page.locator('.card .pill')).toHaveText('טיוטה');
  await expect(page.locator('.card')).toContainText('20:00');
  await page.getByRole('button', { name: 'פרסום המשחק' }).click();
  await expect(page.locator('.card .pill')).toContainText('פורסם');
  await page.getByLabel('שם', { exact: true }).fill('<b>נוספה</b>');
  await page.getByRole('button', { name: 'הוספה' }).click();
  await expect(page.locator('.roster')).toContainText('<b>נוספה</b>');
  await page.getByRole('button', { name: 'הגיעה: <b>נוספה</b>', exact: true }).click();
  await expect(page.getByRole('button', { name: 'הגיעה: <b>נוספה</b>', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.screenshot({ path: `test-results/game-${info.project.name}.png`, fullPage: true });
  await page.getByRole('button', { name: 'שכפול לשבוע הבא' }).click();
  await expect(page.getByLabel('תאריך ושעה')).toHaveValue('2030-01-13T20:00');
  await page.getByRole('button', { name: 'חזרה' }).click();
  await page.locator('.people button').filter({ hasText: title }).click();
  await page.getByRole('button', { name: 'ביטול המשחק' }).click();
  await expect(page.locator('.card .pill')).toHaveText('בוטל');
});

test('administrator sees a weekly game as one row, and changes one week or all of them', async ({ page }, info) => {
  const title = `משחק שבועי ${info.project.name}`;
  page.on('dialog', d => d.accept());
  await as(page, info.project.name, 'super');
  await page.goto('/admin');
  await page.getByRole('button', { name: 'משחק חדש', exact: true }).click();
  await page.getByLabel('שם המשחק').fill(title);
  await page.getByLabel('תאריך ושעה').fill('2031-01-05T20:00');
  await page.getByLabel('חוזר כל שבוע').check();
  await page.getByLabel('לכמה שבועות').fill('3');
  await page.screenshot({ path: `test-results/weekly-${info.project.name}.png`, fullPage: true });
  await page.getByRole('button', { name: 'יצירת המשחקים' }).click();
  const mine = page.locator('.people button').filter({ hasText: title });
  await expect(mine).toHaveCount(1); // one row, however many weeks
  await expect(mine).toContainText('כל יום ראשון בשעה 20:00');
  const row = page.locator('.people li').filter({ hasText: title });
  await page.screenshot({ path: `test-results/series-list-${info.project.name}.png` });
  await row.getByRole('button', { name: 'כל 3 השבועות' }).click();
  await expect(page.locator('.roster li')).toHaveCount(3);
  await page.screenshot({ path: `test-results/series-${info.project.name}.png` });
  await page.getByRole('button', { name: '12 בינואר 2031' }).click();
  await page.getByRole('button', { name: 'מחיקת הטיוטה' }).click();
  await row.getByRole('button', { name: 'כל 2 השבועות' }).click();
  await page.getByRole('button', { name: 'שינוי כל השבועות הבאים' }).click();
  await page.getByLabel('תאריך ושעה של השבוע הראשון').fill('2031-01-06T21:00');
  await page.getByRole('button', { name: 'שמירה', exact: true }).click();
  await expect(mine).toContainText('כל יום שני בשעה 21:00');
  await row.getByRole('button', { name: 'כל 2 השבועות' }).click();
  await page.getByRole('button', { name: 'מחיקת כל השבועות הבאים' }).click();
  await expect(page.getByRole('button', { name: 'משחק חדש', exact: true })).toBeVisible();
  await expect(mine).toHaveCount(0);
});

test('management messages: home page notice and a personal message', async ({ browser }, info) => {
  const p = info.project.name, use = info.project.use as object;
  const admin = await (await browser.newContext(use)).newPage(), member = await (await browser.newContext(use)).newPage();
  for (const x of [admin, member]) { await x.route(/fonts\.(googleapis|gstatic)\.com/, r => r.fulfill({ status: 200, contentType: 'text/css', body: '' })); x.on('dialog', d => d.accept()); }
  await as(admin, p, 'super'); await as(member, p, 'member');
  await admin.goto('/admin');
  await admin.getByRole('tab', { name: 'הודעות' }).click();
  await admin.getByLabel('ההודעה').fill(`<b>עבר</b> ל־20:30 ${p}`);
  await admin.getByRole('button', { name: 'פרסום בדף הבית' }).click();
  await expect(admin.locator('.compose .msg')).toContainText('עד מתי');
  await admin.getByLabel('להציג עד').fill('2032-01-01T20:00');
  await admin.getByRole('button', { name: 'פרסום בדף הבית' }).click();
  await expect(admin.getByRole('link', { name: 'שיתוף בוואטסאפ' })).toHaveAttribute('href', /^https:\/\/wa\.me\/\?text=/);
  await admin.screenshot({ path: `test-results/messages-${p}.png`, fullPage: true });
  await member.goto('/');
  await expect(member.locator('#notices')).toContainText(`<b>עבר</b> ל־20:30 ${p}`);
  await member.screenshot({ path: `test-results/notice-${p}.png` });
  await admin.locator('.log li').filter({ hasText: p }).first().getByRole('button', { name: 'הסרה' }).click();
  await expect(admin.locator('.log li').filter({ hasText: p }).first()).toContainText('הוסרה');

  await admin.getByRole('tab', { name: 'חברות' }).click();
  await admin.getByLabel('חיפוש לפי שם, אימייל או טלפון').fill(`חברה ${p}`);
  await expect(admin.locator('.people li')).toHaveCount(1);
  await admin.locator('.people button').click();
  await admin.getByLabel('היא תראה אותה בעמוד החשבון שלה').fill('שלום לך');
  await admin.locator('dialog').getByRole('button', { name: 'שליחה' }).click();
  await expect(admin.locator('dialog')).toContainText('נשלחה לחברה אחת');
  await member.goto('/account');
  await expect(member.locator('.is-new')).toContainText('שלום לך');
  await member.screenshot({ path: `test-results/inbox-${p}.png` });
  await member.waitForLoadState('networkidle');
  await member.reload();
  await expect(member.locator('#main')).toContainText('שלום לך');
  await expect(member.locator('.is-new')).toHaveCount(0);
});

test('administrator edits the questions, brings back an older version and reads the report', async ({ page }, info) => {
  const p = info.project.name;
  page.on('dialog', d => d.accept());
  await as(page, p, 'super');
  await page.goto('/admin');
  await page.getByRole('tab', { name: 'תוכן האתר' }).click();
  // Both screen sizes run at once on one database, so each edits its own section.
  const rules = p === 'mobile', word = rules ? 'כלל' : 'שאלה';
  if (rules) await page.getByLabel('מה לערוך').selectOption('rules');
  const first = page.getByLabel(`${word} 1`, { exact: true });
  await expect(first).toHaveValue(rules ? 'משתתפות רק נרשמות' : 'איך ומתי נרשמות למשחק?');
  const count = await page.locator('.item').count();
  await first.fill('<b>לא</b>');
  await page.getByRole('button', { name: 'שמירה ופרסום' }).click();
  await expect(page.locator('#panel .msg')).toContainText('HTML');
  await first.fill(`נערך ${p}`);
  await page.getByRole('button', { name: `למטה: ${word} 1`, exact: true }).click();
  await page.getByRole('button', { name: 'שמירה ופרסום' }).click();
  await expect(page.locator('#panel .msg')).toContainText('נשמר');
  await page.screenshot({ path: `test-results/content-${p}.png` });
  await page.goto('/' + (rules ? '#rules' : '#faq'));
  const items = page.locator(rules ? '.rules li' : '#faq-list details');
  await expect(items.nth(1)).toContainText(`נערך ${p}`);
  await expect(items).toHaveCount(count);

  await page.goto('/admin');
  await page.getByRole('tab', { name: 'תוכן האתר' }).click();
  if (rules) await page.getByLabel('מה לערוך').selectOption('rules');
  await page.getByLabel(`${word} 2`, { exact: true }).fill('שוב');
  await page.getByRole('button', { name: 'שמירה ופרסום' }).click();
  await expect(page.locator('#panel .msg')).toContainText('נשמר');
  await page.getByText('גרסאות קודמות').click();
  await page.getByRole('button', { name: 'טעינה לעורך' }).first().click();
  await expect(page.getByLabel(`${word} 2`, { exact: true })).toHaveValue(`נערך ${p}`);

  await page.getByRole('tab', { name: 'דוחות' }).click();
  await expect(page.locator('.stats').first()).toContainText('משחקים שהתקיימו');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `test-results/reports-${p}.png`, fullPage: true });
});

test('administrator writes a blog post, corrects it, takes it down and deletes it', async ({ page }, info) => {
  const p = info.project.name, title = `אימון קליעות ${p}`;
  page.on('dialog', d => d.accept());
  await as(page, p, 'super');
  const open = async () => { await page.goto('/admin'); await page.getByRole('tab', { name: 'תוכן האתר' }).click(); await page.getByLabel('מה לערוך').selectOption('posts'); };
  await open();
  await expect(page.getByRole('button', { name: 'פוסט חדש' })).toBeVisible();
  await expect(page.locator('#panel')).not.toContainText(/null|undefined|false/);
  await page.getByRole('button', { name: 'פוסט חדש' }).click();
  await expect(page.locator('#panel')).not.toContainText(/null|undefined|false/);
  await page.getByLabel('כותרת', { exact: true }).fill(title);
  await page.getByLabel('פתיח').fill('שלושה תרגילים לבית');
  await page.getByLabel('הפוסט', { exact: true }).fill('מתחילות בחימום.');
  await page.getByRole('button', { name: '+ כותרת ביניים' }).click();
  await page.getByRole('button', { name: '+ רשימה' }).click();
  await expect(page.locator('.post-preview h4')).toHaveText('כותרת ביניים');
  await expect(page.locator('.post-preview li')).toHaveCount(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `test-results/post-editor-${p}.png`, fullPage: true });
  await page.getByRole('button', { name: 'פרסום באתר' }).click();
  await expect(page.locator('#panel [role=status]')).toHaveText('הפוסט באתר.');
  const link = (await page.getByRole('link', { name: 'צפייה באתר' }).getAttribute('href'))!;

  await page.goto('/404-first'); await page.goto(link);
  await expect(page.locator('#a-title')).toHaveText(title);
  await expect(page.locator('#a-body li')).toHaveCount(2);
  await expect(page.locator('.game-card').first()).toBeVisible(); // the games load above the post and push it down
  await page.waitForTimeout(1500);
  await expect(page.locator('#a-title')).toBeInViewport();
  await page.screenshot({ path: `test-results/post-${p}.png` });
  await page.locator('#back').click();
  await expect(page.locator('.post-card').first()).toHaveClass(/featured/);
  await page.locator('.post-card', { hasText: title }).getByRole('button').click();
  await expect(page.locator('#a-lede')).toHaveText('שלושה תרגילים לבית');
  await page.getByRole('tab', { name: 'איך זה עובד' }).click();
  await page.locator('#how [data-post="0"]').click(); // links to the built-in posts still open the right one
  await expect(page.locator('#a-title')).toContainText('חוקי המשחק');

  await open();
  const row = page.locator('.roster li', { hasText: title });
  await row.getByRole('button', { name: 'עריכה' }).click();
  await page.getByRole('button', { name: 'הסרה מהאתר ושמירה כטיוטה' }).click();
  await expect(row).toContainText('טיוטה');
  await row.getByRole('button', { name: 'עריכה' }).click();
  await page.getByRole('button', { name: 'מחיקת הפוסט' }).click();
  await expect(page.locator('#panel [role=status]')).toHaveText('הפוסט נמחק.');
  await expect(page.locator('#panel')).not.toContainText(/null|undefined|false/);
  await expect(row).toHaveCount(0);
});

test('administrator edits a built-in post and brings the original back', async ({ page }, info) => {
  const p = info.project.name, n = ({ desktop: 1, mobile: 2, firefox: 3, webkit: 4 } as Record<string, number>)[p]!, title = `נוסח חדש ${p}`;
  page.on('dialog', d => d.accept());
  await as(page, p, 'super');
  const open = async () => { await page.goto('/admin'); await page.getByRole('tab', { name: 'תוכן האתר' }).click(); await page.getByLabel('מה לערוך').selectOption('posts'); };
  await page.goto('/#blog');
  const card = page.locator('.post-card h3', { hasText: '' }), before = await card.allTextContents(), original = before[n]!;
  await card.nth(n).locator('xpath=..').getByRole('button').click();
  const text = await page.locator('#a-body').innerText();

  await open();
  await page.locator('.roster li', { hasText: original }).getByRole('button', { name: 'עריכה' }).click();
  await expect(page.getByRole('button', { name: /טיוטה|מחיקת|המקורי/ })).toHaveCount(0);
  await page.getByLabel('כותרת', { exact: true }).fill(title);
  await page.getByRole('button', { name: 'שמירה ועדכון באתר' }).click();
  await expect(page.locator('#panel [role=status]')).toHaveText('הפוסט באתר.');

  await page.goto('/404-first'); await page.goto('/#post-builtin-' + n);
  await expect(page.locator('#a-title')).toHaveText(title);
  // Saving from the editor changed nothing but the title.
  expect((await page.locator('#a-body').innerText()).replace(/\s+/g, ' ')).toBe(text.replace(/\s+/g, ' '));

  await open();
  await page.locator('.roster li', { hasText: title }).getByRole('button', { name: 'עריכה' }).click();
  await page.getByRole('button', { name: 'חזרה לנוסח המקורי' }).click();
  await expect(page.locator('#panel [role=status]')).toHaveText('הנוסח המקורי חזר לאתר.');
  await page.goto('/404-first'); await page.goto('/#post-builtin-' + n);
  await expect(page.locator('#a-title')).toHaveText(original);
});

test('a signed-in member registers through her account, and a cancelled game lists the guests to tell', async ({ browser }, info) => {
  const p = info.project.name, use = info.project.use as object;
  const admin = await (await browser.newContext(use)).newPage(), member = await (await browser.newContext(use)).newPage();
  const asked: string[] = [];
  for (const x of [admin, member]) { await x.route(/fonts\.(googleapis|gstatic)\.com/, r => r.fulfill({ status: 200, contentType: 'text/css', body: '' })); x.on('dialog', d => { asked.push(d.message()); d.accept(); }); }
  await as(admin, p, 'super'); await as(member, p, 'member');
  await member.goto('/');
  const card = member.locator('.game-card').first();
  await expect(card.getByRole('link', { name: 'להרשמה דרך החשבון שלי' })).toBeVisible();
  await expect(card.getByRole('button', { name: 'להרשמת בת נוספת' })).toBeVisible();
  await expect(card.getByRole('button', { name: 'להרשמה', exact: true })).toHaveCount(0);
  await member.screenshot({ path: `test-results/member-home-${p}.png`, fullPage: true });

  const title = `משחק לביטול ${p}`;
  await admin.goto('/admin');
  await admin.getByRole('button', { name: 'משחק חדש', exact: true }).click();
  await admin.getByLabel('שם המשחק').fill(title);
  await admin.getByLabel('תאריך ושעה').fill('2033-01-05T20:00');
  await admin.getByRole('button', { name: 'שמירה כטיוטה' }).click();
  await admin.getByRole('button', { name: 'פרסום המשחק' }).click();
  await admin.getByLabel('שם', { exact: true }).fill(`חברה ${p}`);
  await admin.getByRole('button', { name: 'הוספה' }).click();
  await expect(admin.locator('.roster li')).toHaveCount(1);
  expect(asked.some(q => q.includes('לרשום אותה דרך החשבון'))).toBe(true);
  await admin.getByLabel('שם', { exact: true }).fill('אורחת לביטול');
  await admin.getByLabel('טלפון (לא חובה)').fill('052-0000000');
  await admin.getByRole('button', { name: 'הוספה' }).click();
  await expect(admin.locator('.roster li')).toHaveCount(2);
  await admin.getByRole('button', { name: 'ביטול המשחק' }).click();
  await expect(admin.locator('.card')).toContainText('לא קיבלו הודעה מהאתר: 1');
  await expect(admin.getByRole('link', { name: 'הודעה בוואטסאפ' })).toHaveAttribute('href', /^https:\/\/wa\.me\/972520000000\?text=/);
  await admin.screenshot({ path: `test-results/tell-${p}.png`, fullPage: true });
});
