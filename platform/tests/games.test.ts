import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { publishDue, reserveFixed } from '../src/registrations';
import { addUser, caller, makeEnv } from './helpers';

let t: Awaited<ReturnType<typeof makeEnv>>, call: ReturnType<typeof caller>;
beforeEach(async () => { t = await makeEnv(); call = caller(t.env); });
afterEach(() => t.dispose());
const json = async (r: Response | Promise<Response>) => (await r).json() as Promise<any>;
const hours = (h: number) => new Date(Date.now() + h * 3600e3);
const local = (d: Date) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jerusalem', dateStyle: 'short', timeStyle: 'short' }).format(d).replace(' ', 'T');
const body = (h = 20, over = {}) => ({
  title: 'משחק בדיקה', place: 'אולם', mapUrl: '', startsAt: local(hours(h)), minutes: 90, capacity: 12, minPlayers: 8, fixedQuota: 8, price: 15,
  flexHours: 48, openHours: 24, freeCancelHours: 24, closeMinutes: 30, autoPromote: true, allowOverlap: true, ...over
});
const guest = (name: string, key: string) => ({ action: 'signup', key, name, phone: '050-0000000', consent: true, website: '' });
const exec = (b: unknown) => call(null, 'POST', '/api/games/exec', b);
async function published(admin: string, h = 20, over = {}) {
  const { id } = await json(call(admin, 'POST', '/api/admin/events', body(h, over)));
  expect((await call(admin, 'POST', `/api/admin/events/${id}/state`, { state: 'published' })).status).toBe(200);
  return id as string;
}

describe('who may do what', () => {
  const POST = { title: 'פוסט', tag: 'עדכון', lede: 'פתיח', body: 'טקסט', state: 'draft' };
  const ROUTES: [string, string, unknown, string[]][] = [
    ['GET', '/api/admin/events', undefined, ['moderator', 'admin', 'super']],
    ['GET', '/api/admin/events/:e', undefined, ['moderator', 'admin', 'super']],
    ['POST', '/api/admin/registrations/:r/mark', { attendance: 'present' }, ['moderator', 'admin', 'super']],
    ['POST', '/api/admin/registrations/:r/mark', { paid: true }, ['admin', 'super']],
    ['GET', '/api/admin/events/:e/people.csv', undefined, ['admin', 'super']],
    ['POST', '/api/admin/events', body(), ['admin', 'super']],
    ['POST', '/api/admin/events/bulk-edit', { ...body(300), ids: ['x'], from: { id: 'x', startsAt: '' } }, ['admin', 'super']],
    ['POST', '/api/admin/events/bulk-delete', { ids: ['x'] }, ['admin', 'super']],
    ['DELETE', '/api/admin/events/:d', undefined, ['admin', 'super']],
    ['PATCH', '/api/admin/events/:e', body(21), ['admin', 'super']],
    ['POST', '/api/admin/events/:e/people', { name: 'נוספה', phone: '' }, ['admin', 'super']],
    ['POST', '/api/admin/registrations/:w/promote', undefined, ['admin', 'super']],
    ['POST', '/api/admin/registrations/:r/cancel', { returnEntry: false }, ['admin', 'super']],
    ['POST', '/api/admin/events/:e/state', { state: 'cancelled' }, ['admin', 'super']],
    ['GET', '/api/admin/users/:u/passes', undefined, ['admin', 'super']],
    ['POST', '/api/admin/users/:u/passes', { kind: 'flex', paid: true }, ['admin', 'super']],
    ['GET', '/api/admin/settings', undefined, ['super']],
    ['PUT', '/api/admin/settings', { retentionMonths: null }, ['super']],
    ['GET', '/api/admin/settings/backup.json', undefined, ['super']],
    ['GET', '/api/admin/content/faq', undefined, ['admin', 'super']],
    ['PUT', '/api/admin/content/faq', { base: 0, items: [{ title: 'שאלה', body: 'תשובה' }] }, ['admin', 'super']],
    ['GET', '/api/admin/content/posts', undefined, ['admin', 'super']],
    ['POST', '/api/admin/content/posts', { id: '7b0f3a52-8f1e-4c54-9d0e-1f2a3b4c5d6e', ...POST }, ['admin', 'super']],
    ['PUT', '/api/admin/content/posts/:b', { ...POST, version: 1 }, ['admin', 'super']],
    ['DELETE', '/api/admin/content/posts/:b', undefined, ['admin', 'super']],
    ['GET', '/api/admin/reports?from=2026-01-01&to=2026-12-31', undefined, ['admin', 'super']],
    ['GET', '/api/admin/reports/games.csv?from=2026-01-01&to=2026-12-31', undefined, ['admin', 'super']],
    ['GET', '/api/admin/messages', undefined, ['admin', 'super']],
    ['POST', '/api/admin/messages', { id: '7b0f3a52-8f1e-4c54-9d0e-1f2a3b4c5d6e', audience: 'all', body: 'שלום' }, ['admin', 'super']],
    ['DELETE', '/api/admin/messages/:m', undefined, ['admin', 'super']],
    ['GET', '/api/admin/interest', undefined, ['admin', 'super']],
    ['GET', '/api/admin/interest/people.csv', undefined, ['admin', 'super']],
    ['DELETE', '/api/admin/interest/:i', undefined, ['admin', 'super']],
    ['POST', '/api/admin/passes/:p', { action: 'freeze' }, ['admin', 'super']]
  ];
  it.each(['member', 'moderator', 'admin', 'super', 'pending admin', 'nobody'])('%s', async role => {
    const boss = await addUser(t.db, 'super'), other = await addUser(t.db, 'member');
    const actor = role === 'nobody' ? null : await addUser(t.db, (role.split(' ').pop()) as any, role.startsWith('pending') ? 'pending' : 'active');
    for (const [method, url, b, allowed] of ROUTES) {
      const e = await published(boss.cookie, 20, { capacity: 2, minPlayers: 2, fixedQuota: 0, autoPromote: false });
      for (const n of ['אחת', 'שתיים', 'שלוש']) await exec(guest(n, e));
      const ppl = (await json(call(boss.cookie, 'GET', '/api/admin/events/' + e))).people;
      if (url.includes(':w')) await call(boss.cookie, 'POST', `/api/admin/registrations/${ppl[1].id}/cancel`, { returnEntry: false });
      const p = (await json(call(boss.cookie, 'POST', `/api/admin/users/${other.id}/passes`, { kind: 'flex', paid: false }))).id;
      const d = url.includes(':d') ? (await json(call(boss.cookie, 'POST', '/api/admin/events', body()))).id : '';
      const i = `i-${actor?.id ?? 'x'}`;
      await t.db.prepare("INSERT OR IGNORE INTO interests (id, topic, name, phone, token_hash, created_at) VALUES (?1, 'football', ?1, '0500000000', ?1, '')").bind(i).run();
      await t.db.prepare("INSERT OR IGNORE INTO announcements (id, audience, body, created_at) VALUES (?, 'all', 'x', '')").bind(i).run();
      await t.db.prepare("INSERT OR REPLACE INTO posts (id, title, tag, lede, body, created_at, updated_at) VALUES (?, 'x', 'x', 'x', 'x', '', '')").bind(i).run();
      const path = url.replace(':b', i).replace(':m', i).replace(':i', i).replace(':d', d).replace(':e', e).replace(':r', ppl[0].id).replace(':w', ppl[2].id).replace(':u', other.id).replace(':p', p);
      const r = await call(actor?.cookie ?? null, method, path, method === 'PATCH' ? { ...b as object, capacity: 2, minPlayers: 2, fixedQuota: 0 } : b);
      const good = url.includes('/bulk-') ? 409 : 200; // allowed in, but "x" is no game
      expect(r.status, `${method} ${url} ${JSON.stringify(b)}`).toBe(role === 'nobody' ? 401 : allowed.includes(role) ? good : 403);
    }
  }, 60_000);
  it('a moderator sees names but no phone numbers', async () => {
    const a = await addUser(t.db, 'admin'), m = await addUser(t.db, 'moderator'), e = await published(a.cookie);
    await exec(guest('שחקנית', e));
    const seen = await json(call(m.cookie, 'GET', '/api/admin/events/' + e));
    expect(seen.people[0].name).toBe('שחקנית');
    expect(JSON.stringify(seen)).not.toContain('0500000000');
    expect((await json(call(a.cookie, 'GET', '/api/admin/events/' + e))).people[0].phone).toBe('0500000000');
  });
  it('the exported list keeps formulas harmless', async () => {
    const a = await addUser(t.db, 'admin'), e = await published(a.cookie);
    await exec(guest('=HYPERLINK("x")', e));
    expect(await (await call(a.cookie, 'GET', `/api/admin/events/${e}/people.csv`)).text()).toContain('"\'=HYPERLINK(""x"")"');
  });
});

describe('guests on the home page', () => {
  it('sign up, see their place, cancel; the answer never contains names or phones', async () => {
    const a = await addUser(t.db, 'admin'), e = await published(a.cookie);
    const s = await json(exec(guest('שחקנית', e)));
    expect(s).toMatchObject({ ok: true, key: e, mine: 1, count: 1, waiting: 0 });
    const text = await (await exec({ action: 'status', tokens: [s.token, 'other'] })).text(), st = JSON.parse(text);
    expect(st).toMatchObject({ mineMap: { [s.token]: 1, other: null }, games: [{ key: e, count: 1, waiting: 0, max: 12, min: 8, cancelled: false, stage: null }] });
    expect(text).not.toMatch(/שחקנית|0500000000/);
    expect(JSON.stringify((await t.db.prepare('SELECT * FROM registrations').all()).results)).not.toContain(s.token);
    expect(await json(exec({ action: 'cancel', token: 'other' }))).toMatchObject({ ok: false });
    expect(await json(exec({ action: 'cancel', token: s.token }))).toEqual({ ok: true, count: 0, waiting: 0 });
    expect(await json(exec({ action: 'cancel', token: s.token }))).toMatchObject({ ok: false });
  });
  it('drafts are hidden, a cancelled game says so, and the pass window is announced', async () => {
    const a = await addUser(t.db, 'admin');
    await call(a.cookie, 'POST', '/api/admin/events', body());
    const e = await published(a.cookie, 40), x = await published(a.cookie, 45);
    await call(a.cookie, 'POST', `/api/admin/events/${x}/state`, { state: 'cancelled' });
    const st = await json(exec({ action: 'status', tokens: [] }));
    expect(st.games.map((g: any) => [g.key, g.cancelled])).toEqual([[e, false], [x, true]]);
    expect(st.games[0].stage).toContain('פתוח כעת לבעלות מנוי');
    expect(await json(exec(guest('מוקדמת', e)))).toEqual({ ok: false, message: 'ההרשמה עוד לא נפתחה.' });
  });
  it.each([['robot', { website: 'x' }], ['bad phone', { phone: '123' }], ['no phone', { phone: '' }], ['no name', { name: ' ' }], ['no consent', { consent: false }], ['unknown game', { key: 'x' }]])('refuses: %s', async (_, over) => {
    const a = await addUser(t.db, 'admin'), e = await published(a.cookie);
    expect((await json(exec({ ...guest('שחקנית', e), ...over }))).ok).toBe(false);
    expect((await t.db.prepare('SELECT count(*) AS n FROM registrations').first<any>()).n).toBe(0);
  });
  it('refuses another site, falls back to demo games without a database, and does not exist in production without one', async () => {
    expect((await call(null, 'POST', '/api/games/exec', { action: 'status', tokens: [] }, { origin: 'https://evil.example' })).status).toBe(403);
    const status = { action: 'status', tokens: [] };
    expect((await json(caller({ ...t.env, DB: undefined } as never)(null, 'POST', '/api/games/exec', status))).games).toHaveLength(3);
    expect((await caller({ ...t.env, DB: undefined, APP_ENV: 'production' } as never)(null, 'POST', '/api/games/exec', status)).status).toBe(404);
  });
});

describe('members and passes', () => {
  it('pass → early entry → own games → late cancel uses the entry', async () => {
    const a = await addUser(t.db, 'admin'), m = await addUser(t.db, 'member');
    const early = await published(a.cookie, 40), soon = await published(a.cookie, 20);
    expect((await json(call(m.cookie, 'POST', '/api/me/games/' + early, { consent: true }))).code).toBe('early');
    expect((await call(a.cookie, 'POST', `/api/admin/users/${m.id}/passes`, { kind: 'flex', paid: true })).status).toBe(200);
    expect((await call(m.cookie, 'POST', '/api/me/games/' + early, {})).status).toBe(400);
    for (const g of [early, soon]) expect((await call(m.cookie, 'POST', '/api/me/games/' + g, { consent: true })).status).toBe(200);
    let mine = await json(call(m.cookie, 'GET', '/api/me/games'));
    expect(mine.passes[0]).toMatchObject({ balance: 6, entries: 8, price: 120, paid: true });
    expect(mine.games.map((g: any) => g.mine)).toEqual([{ status: 'confirmed', track: 'flex', queue: null, freeCancel: false }, { status: 'confirmed', track: 'flex', queue: null, freeCancel: true }]);
    for (const g of [early, soon]) expect((await call(m.cookie, 'DELETE', '/api/me/games/' + g)).status).toBe(200);
    mine = await json(call(m.cookie, 'GET', '/api/me/games'));
    expect(mine.passes[0].balance).toBe(7);
  });
  it('a new fixed member gets published games; the ninth is refused; freezing adds the lost time', async () => {
    const a = await addUser(t.db, 'admin'), e = await published(a.cookie, 100), ids: string[] = [], people = [];
    for (let i = 0; i < 9; i++) people.push(await addUser(t.db, 'member'));
    for (const [i, p] of people.entries()) {
      const r = await call(a.cookie, 'POST', `/api/admin/users/${p.id}/passes`, { kind: 'fixed', paid: false });
      expect(r.status).toBe(i < 8 ? 200 : 409);
      if (i < 8) ids.push((await json(r)).id);
    }
    expect((await json(call(a.cookie, 'GET', '/api/admin/events/' + e))).event.count).toBe(8);
    const act = (b: object) => call(a.cookie, 'POST', '/api/admin/passes/' + ids[0], b);
    const get = () => t.db.prepare('SELECT * FROM passes WHERE id = ?').bind(ids[0]).first<any>();
    const before = await get();
    expect((await act({ action: 'freeze' })).status).toBe(200);
    expect((await act({ action: 'freeze' })).status).toBe(409);
    await t.db.prepare('UPDATE passes SET frozen_at = ? WHERE id = ?').bind(hours(-240).toISOString(), ids[0]).run();
    await act({ action: 'unfreeze' });
    expect(Math.round((Date.parse((await get()).expires_at) - Date.parse(before.expires_at)) / 86400e3)).toBe(10);
    expect((await act({ action: 'correct', delta: -16, note: 'טעות' })).status).toBe(409); // below zero
    expect((await act({ action: 'correct', delta: 2 })).status).toBe(400); // a reason is required
    expect((await act({ action: 'correct', delta: 2, note: 'פיצוי' })).status).toBe(200);
    const h = await json(call(a.cookie, 'GET', `/api/admin/users/${people[0]!.id}/passes`));
    expect(h.passes[0].balance).toBe(17);
    expect(h.history.map((x: any) => x.reason).sort()).toEqual(['bought', 'corrected', 'returned', 'used', 'used']); // frozen: her place was freed, then given back
  });
  it('a deleted account leaves its future place to the next in line and no personal details behind', async () => {
    const a = await addUser(t.db, 'admin'), m = await addUser(t.db, 'member', 'active', { name: 'שם פרטי' });
    const e = await published(a.cookie, 20, { capacity: 2, minPlayers: 2, fixedQuota: 0 });
    await call(m.cookie, 'POST', '/api/me/games/' + e, { consent: true });
    await exec(guest('אחת', e)); await exec(guest('שתיים', e));
    expect((await call(m.cookie, 'DELETE', '/api/me')).status).toBe(200);
    const { results } = await t.db.prepare('SELECT name, phone, status, user_id FROM registrations ORDER BY seq').all<any>();
    expect(results[0]).toEqual({ name: 'חשבון שנמחק', phone: null, status: 'cancelled', user_id: null });
    expect(results.slice(1).map(r => r.status)).toEqual(['confirmed', 'confirmed']);
  });
});

describe('editing games', () => {
  it.each([['no title', { title: '' }], ['bad time', { startsAt: '2027-02-31T20:00' }], ['script link', { mapUrl: 'javascript:alert(1)' }], ['more fixed places than places', { capacity: 5, minPlayers: 5 }],
    ['opens after it closes', { openHours: 1, closeMinutes: 90 }], ['passes later than everyone', { flexHours: 12 }]])('refuses: %s', async (_, over) => {
    const a = await addUser(t.db, 'admin');
    expect((await call(a.cookie, 'POST', '/api/admin/events', body(20, over))).status).toBe(400);
  });
  it('cannot shrink below the players or hide a game with players', async () => {
    const a = await addUser(t.db, 'admin'), e = await published(a.cookie);
    for (const n of ['אחת', 'שתיים', 'שלוש']) await exec(guest(n, e));
    expect((await call(a.cookie, 'PATCH', '/api/admin/events/' + e, body(20, { capacity: 2, minPlayers: 2, fixedQuota: 0 }))).status).toBe(409);
    expect((await call(a.cookie, 'POST', `/api/admin/events/${e}/state`, { state: 'draft' })).status).toBe(409);
    expect((await call(a.cookie, 'POST', `/api/admin/events/${e}/state`, { state: 'cancelled' })).status).toBe(200);
    expect((await call(a.cookie, 'POST', `/api/admin/events/${e}/state`, { state: 'published' })).status).toBe(409);
    await reserveFixed(t.db, e, new Date().toISOString());
    expect((await json(call(a.cookie, 'GET', '/api/admin/audit'))).entries.map((x: any) => x.action)).toEqual(['event.cancelled', 'event.published', 'event.created']);
  });
});

it('sign-ups, checking the games and administration are limited separately', async () => {
  const keys: string[] = [], limiter = { limit: async ({ key }: { key: string }) => { keys.push(key); return { success: !key.startsWith('signup:') }; } };
  const limited = caller({ ...t.env, AUTH_LIMITER: limiter, API_LIMITER: limiter } as never);
  expect((await limited(null, 'POST', '/api/games/exec', { action: 'status', tokens: [] })).status).toBe(200);
  const r = await limited(null, 'POST', '/api/games/exec', guest('שחקנית', 'x'));
  expect(r.status).toBe(429);
  expect((await r.json() as any).message).toContain('יותר מדי בקשות');
  expect(keys).toEqual(['games:unknown', 'games:unknown', 'signup:unknown']);
});

describe('weekly games', () => {
  const wall = (iso: string) => local(new Date(iso)).slice(11);
  const weekly = async (admin: string, h: number, weeks: number, over = {}) => (await json(call(admin, 'POST', '/api/admin/events', body(h, { weeks, ...over })))).ids as string[];
  const states = async () => (await t.db.prepare('SELECT state FROM events ORDER BY starts_at').all<any>()).results.map(r => r.state);

  it('creates one game a week at the same hour in Israel, summer and winter', async () => {
    const a = await addUser(t.db, 'admin');
    await weekly(a.cookie, 0, 26, { startsAt: '2027-01-10T20:00' });
    const { results } = await t.db.prepare('SELECT starts_at, publish_at FROM events ORDER BY starts_at').all<any>();
    expect(results).toHaveLength(26);
    expect(new Set(results.map(r => wall(r.starts_at)))).toEqual(new Set(['20:00']));
    expect(new Set(results.map(r => r.starts_at.slice(11, 13)))).toEqual(new Set(['18', '17'])); // the clock changed on the way
    expect(local(new Date(results[25].starts_at)).slice(0, 10)).toBe('2027-07-04');
  });
  it('publishes each game a week before, reserves fixed places once and takes one entry a week', async () => {
    const a = await addUser(t.db, 'admin'), m = await addUser(t.db, 'member');
    await call(a.cookie, 'POST', `/api/admin/users/${m.id}/passes`, { kind: 'fixed', paid: true });
    await weekly(a.cookie, 100, 4);
    const balance = async () => (await json(call(a.cookie, 'GET', `/api/admin/users/${m.id}/passes`))).passes[0].balance;
    expect(await states()).toEqual(['published', 'draft', 'draft', 'draft']);
    expect(await balance()).toBe(15);
    const later = hours(7 * 24 + 1).toISOString();
    await Promise.all([publishDue(t.db, later), publishDue(t.db, later)]);
    expect(await states()).toEqual(['published', 'published', 'draft', 'draft']);
    expect(await balance()).toBe(14);
    expect((await t.db.prepare("SELECT count(*) AS n FROM audit_logs WHERE action = 'event.auto_published'").first<any>()).n).toBe(2);
    expect((await json(exec({ action: 'status', tokens: [] }))).games).toHaveLength(2);
  });
  it('one draft can be moved or deleted alone; ordinary drafts and hidden games are never published by themselves', async () => {
    const a = await addUser(t.db, 'admin'), ids = await weekly(a.cookie, 100, 3);
    const plain = (await json(call(a.cookie, 'POST', '/api/admin/events', body(100)))).id;
    expect((await call(a.cookie, 'DELETE', '/api/admin/events/' + ids[0])).status).toBe(409); // published
    expect((await call(a.cookie, 'DELETE', '/api/admin/events/' + ids[1])).status).toBe(200);
    expect((await call(a.cookie, 'PATCH', '/api/admin/events/' + ids[2], body(1000))).status).toBe(200);
    expect((await call(a.cookie, 'POST', `/api/admin/events/${ids[0]}/state`, { state: 'draft' })).status).toBe(200);
    await publishDue(t.db, hours(1000 - 169).toISOString());
    const state = async (id: string) => (await t.db.prepare('SELECT state FROM events WHERE id = ?').bind(id).first<any>()).state;
    expect([await state(ids[0]!), await state(ids[2]!), await state(plain)]).toEqual(['draft', 'draft', 'draft']);
    await publishDue(t.db, new Date().toISOString());
    expect(await state(plain)).toBe('draft');
    await publishDue(t.db, hours(1000 - 167).toISOString());
    expect(await state(ids[2]!)).toBe('published');
  });
  it('all unpublished weeks move together across the clock change; published weeks stay', async () => {
    const a = await addUser(t.db, 'admin'), ids = await weekly(a.cookie, 0, 20, { startsAt: '2030-01-06T20:00' }); // Sundays
    await call(a.cookie, 'POST', `/api/admin/events/${ids[0]}/state`, { state: 'published' });
    const r = await json(call(a.cookie, 'POST', '/api/admin/events/bulk-edit', { ...body(0, { startsAt: '2030-01-14T21:15', capacity: 14, title: 'חדש' }), ids: ids.slice(1), from: { id: ids[1], startsAt: '2030-01-13T18:00:00.000Z' } })); // the first unpublished: 13 January
    expect(r).toEqual({ ok: true, changed: 19 });
    const { results } = await t.db.prepare('SELECT * FROM events ORDER BY starts_at').all<any>();
    expect(results.map(e => local(new Date(e.starts_at))).slice(0, 3)).toEqual(['2030-01-06T20:00', '2030-01-14T21:15', '2030-01-21T21:15']);
    expect(new Set(results.slice(1).map(e => `${wall(e.starts_at)} ${e.capacity} ${e.title}`))).toEqual(new Set(['21:15 14 חדש']));
    expect(results[0].capacity).toBe(12);
    expect(Date.parse(results[5].starts_at) - Date.parse(results[5].publish_at)).toBe(7 * 86400e3);
  });
  it('all unpublished weeks are deleted together; the list shows more than fifty games', async () => {
    const a = await addUser(t.db, 'admin'), ids = [...await weekly(a.cookie, 100, 26), ...await weekly(a.cookie, 102, 26)];
    expect((await json(call(a.cookie, 'GET', '/api/admin/events'))).events).toHaveLength(52);
    expect(await json(call(a.cookie, 'POST', '/api/admin/events/bulk-delete', { ids: ids.slice(0, 26) }))).toEqual({ ok: true, changed: 25 });
    expect((await json(call(a.cookie, 'GET', '/api/admin/events'))).events).toHaveLength(27);
    expect((await call(a.cookie, 'POST', '/api/admin/events/bulk-delete', { ids: [ids[0]] })).status).toBe(409);
    expect((await json(call(a.cookie, 'GET', '/api/admin/audit'))).entries.filter((x: any) => x.action === 'event.created')).toHaveLength(2); // one line for each weekly game
  });
  it.each([0, 27, 1.5, 'x'])('refuses %s weeks', async weeks => {
    const a = await addUser(t.db, 'admin');
    expect((await call(a.cookie, 'POST', '/api/admin/events', body(100, { weeks }))).status).toBe(400);
  });
});
