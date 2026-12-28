import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { restoreSql } from '../scripts/restore-sql.mjs';
import { purge } from '../src/settings';
import { addUser, caller, makeEnv, ORIGIN } from './helpers';

let t: Awaited<ReturnType<typeof makeEnv>>, call: ReturnType<typeof caller>;
beforeEach(async () => { t = await makeEnv(); call = caller(t.env); });
afterEach(async () => { vi.unstubAllGlobals(); await t.dispose(); });
const json = async (r: Response | Promise<Response>) => (await r).json() as Promise<any>;
const event = (id: string, start: string, state = 'published') => t.db.prepare(`INSERT INTO events (id, title, starts_at, ends_at, capacity, min_players, fixed_quota, price, state, flex_opens_at, opens_at, free_cancel_until, closes_at)
  VALUES (?1, 'משחק', ?2, ?3, 12, 8, 8, 15, ?4, '2020', '2020', '2020', ?2)`).bind(id, start, start.replace('T18', 'T20'), state).run();

describe('robot check', () => {
  const host = new URL(ORIGIN).hostname, good = { success: true, action: 'signup', hostname: host };
  const soon = () => new Date(Date.now() + 86400e3).toISOString().replace(/T.*/, 'T18:00:00.000Z');
  const attempt = async (env: object, answer: unknown, over: object = {}) => {
    const fetched = vi.fn(async (_url: string, _init: RequestInit) => answer instanceof Error ? Promise.reject(answer) : answer instanceof Response ? answer : Response.json(answer));
    vi.stubGlobal('fetch', fetched);
    const r = await json(caller({ ...t.env, ...env } as never)(null, 'POST', '/api/games/exec', { action: 'signup', key: 'e', name: 'שחקנית', phone: '0500000000', consent: true, turnstile: 'tok', ...over }));
    return { ok: r.ok, fetched };
  };
  const on = { TURNSTILE_SITE_KEY: 'site', TURNSTILE_SECRET: 'hidden' };
  beforeEach(() => event('e', soon()));

  it('accepts a verified token and sends the secret only to Cloudflare', async () => {
    const { ok, fetched } = await attempt(on, good);
    expect(ok).toBe(true);
    expect(fetched.mock.calls[0]![0]).toBe('https://challenges.cloudflare.com/turnstile/v0/siteverify');
    expect(String(fetched.mock.calls[0]![1].body)).toContain('secret=hidden&response=tok');
    const status = await (await caller({ ...t.env, ...on } as never)(null, 'POST', '/api/games/exec', { action: 'status', tokens: [] })).text();
    expect(status).toContain('"turnstile":"site"');
    expect(status).not.toContain('hidden');
  });
  it.each([['a refused token', { success: false }, {}], ['a token for another action', { ...good, action: 'interest' }, {}], ['a token from another site', { ...good, hostname: 'evil.example' }, {}],
    ['no token', good, { turnstile: undefined }], ['a failing service', new Response('', { status: 500 }), {}], ['no connection', new Error('down'), {}]])('refuses %s', async (_, answer, over) => {
    expect((await attempt(on, answer, over)).ok).toBe(false);
    expect((await t.db.prepare('SELECT count(*) AS n FROM registrations').first<any>()).n).toBe(0);
  });
  it('production without the check refuses, other environments accept', async () => {
    expect((await attempt({ APP_ENV: 'production' }, good)).ok).toBe(false);
    expect((await attempt({}, good)).ok).toBe(true);
  });
  it('protects the football list too', async () => {
    vi.stubGlobal('fetch', async () => Response.json(good)); // made for sign-up, not for this form
    expect((await caller({ ...t.env, ...on } as never)(null, 'POST', '/api/interest', { action: 'join', name: 'שם', phone: '0500000000', turnstile: 'tok' })).status).toBe(403);
  });
});

describe('old details', () => {
  const now = '2027-06-15T00:00:00.000Z';
  beforeEach(async () => {
    const m = await addUser(t.db, 'member');
    await event('old', '2026-01-10T18:00:00.000Z'); await event('new', '2027-05-10T18:00:00.000Z');
    await t.db.batch([['r1', 'old', null], ['r2', 'new', null], ['r3', 'old', m.id]].map(([id, e, u]) =>
      t.db.prepare("INSERT INTO registrations (id, event_id, user_id, name, phone, track, status, token_hash, paid, created_at) VALUES (?1, ?2, ?3, 'שם', '050' || ?1, 'single', 'confirmed', ?1, 1, '')").bind(id, e, u)));
    await t.db.prepare("INSERT INTO announcements (id, audience, body, created_at) VALUES ('a1', 'all', 'ישנה', '2026-01-01'), ('a2', 'all', 'חדשה', '2027-06-01')").run();
  });
  const names = async () => (await t.db.prepare('SELECT id, name, phone, paid FROM registrations ORDER BY id').all<any>()).results;

  it('nothing is removed until the owner chooses', async () => {
    const before = await names();
    await purge(t.db, now);
    expect(await names()).toEqual(before);
  });
  it('then only guests of old games and old messages are removed, and the numbers stay', async () => {
    const boss = await addUser(t.db, 'super');
    expect((await call(boss.cookie, 'PUT', '/api/admin/settings', { retentionMonths: 7 })).status).toBe(400);
    expect((await call(boss.cookie, 'PUT', '/api/admin/settings', { retentionMonths: 12 })).status).toBe(200);
    await purge(t.db, now); await purge(t.db, now);
    expect(await names()).toEqual([{ id: 'r1', name: 'פרטים שנמחקו', phone: null, paid: 1 }, { id: 'r2', name: 'שם', phone: '050r2', paid: 1 }, { id: 'r3', name: 'שם', phone: '050r3', paid: 1 }]);
    expect((await t.db.prepare('SELECT group_concat(id) AS ids FROM announcements').first<any>()).ids).toBe('a2');
    expect((await t.db.prepare("SELECT count(*) AS n FROM audit_logs WHERE action = 'data.purged'").first<any>()).n).toBe(1);
    await call(boss.cookie, 'PUT', '/api/admin/settings', { retentionMonths: null });
    expect((await json(call(boss.cookie, 'GET', '/api/admin/settings'))).retentionMonths).toBeNull();
  });
});

describe('backup', () => {
  it('restores every row into an empty database, and holds no sessions', async () => {
    const boss = await addUser(t.db, 'super', 'active', { name: "ד'נה; DROP TABLE users;--\nשורה" }), m = await addUser(t.db, 'member');
    await event('e', '2027-01-10T18:00:00.000Z');
    await call(boss.cookie, 'POST', `/api/admin/users/${m.id}/passes`, { kind: 'fixed', paid: true });
    await call(boss.cookie, 'POST', '/api/admin/messages', { id: crypto.randomUUID(), audience: 'all', body: 'שלום' });
    await call(boss.cookie, 'PUT', '/api/admin/content/faq', { base: 0, items: [{ title: 'שאלה', body: "תשובה עם ' ועם \"" }] });
    await call(boss.cookie, 'POST', '/api/admin/content/posts', { id: crypto.randomUUID(), title: 'פוסט', tag: 'עדכון', lede: 'פתיח', body: "שורה 'אחת'\nשורה", state: 'published' });
    const res = await call(boss.cookie, 'GET', '/api/admin/settings/backup.json'), text = await res.text(), backup = JSON.parse(text);
    expect(res.headers.get('content-disposition')).toMatch(/opencourt-backup-\d{4}-\d\d-\d\d\.json/);
    expect(backup.tables.pass_entries.length).toBeGreaterThan(0);
    for (const s of (await t.db.prepare('SELECT token FROM sessions').all<any>()).results) expect(text).not.toContain(s.token);

    const fresh = await makeEnv();
    try {
      await fresh.db.batch(restoreSql(backup).map((s: string) => fresh.db.prepare(s)));
      const tables = Object.keys(backup.tables);
      const again = await fresh.db.batch(tables.map(x => fresh.db.prepare(`SELECT * FROM ${x}`)));
      expect(Object.fromEntries(tables.map((x, i) => [x, again[i]!.results]))).toEqual(backup.tables);
    } finally { await fresh.dispose(); }
  });
  it('every table is either in the backup or left out on purpose', async () => {
    const boss = await addUser(t.db, 'super'), backup = await json(call(boss.cookie, 'GET', '/api/admin/settings/backup.json'));
    const { results } = await t.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'").all<any>();
    expect(results.map(r => r.name).filter(n => !(n in backup.tables)).sort()).toEqual(['sessions', 'verifications']);
  });
});
