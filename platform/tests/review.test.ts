// One test for each problem found by the independent review of 27 December 2026.
import { afterEach, beforeEach, expect, it } from 'vitest';
import { publishDue } from '../src/registrations';
import { purge } from '../src/settings';
import { addUser, caller, makeEnv } from './helpers';

let t: Awaited<ReturnType<typeof makeEnv>>, call: ReturnType<typeof caller>, boss: { id: string; cookie: string };
beforeEach(async () => { t = await makeEnv(); call = caller(t.env); boss = await addUser(t.db, 'super'); });
afterEach(() => t.dispose());
const json = async (r: Response | Promise<Response>) => (await r).json() as Promise<any>;
const local = (h: number) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jerusalem', dateStyle: 'short', timeStyle: 'short' }).format(Date.now() + h * 3600e3).replace(' ', 'T');
const body = (h: number, over = {}) => ({ title: 'משחק', place: 'אולם', mapUrl: '', startsAt: local(h), minutes: 90, capacity: 12, minPlayers: 2, fixedQuota: 8, price: 15,
  flexHours: 48, openHours: 24, freeCancelHours: 24, closeMinutes: 30, autoPromote: true, allowOverlap: true, ...over });
const A = (method: string, url: string, b?: unknown) => json(call(boss.cookie, method, '/api/admin' + url, b));
const publish = async (h: number, over = {}) => { const { id } = await A('POST', '/events', body(h, over)); await A('POST', `/events/${id}/state`, { state: 'published' }); return id as string; };
const pass = (u: { id: string }, kind = 'fixed') => A('POST', `/users/${u.id}/passes`, { kind, paid: true });
const balance = async (u: { id: string }) => (await A('GET', `/users/${u.id}/passes`)).passes.reduce((n: number, p: any) => n + p.balance, 0);
const leave = (u: { cookie: string }, e: string) => json(call(u.cookie, 'DELETE', '/api/me/games/' + e));
const people = async (e: string) => (await A('GET', '/events/' + e)).people as any[];
const active = async (e: string) => (await people(e)).filter(p => p.status !== 'cancelled');
const guest = (name: string, key: string, phone = '0520000000') => json(call(null, 'POST', '/api/games/exec', { action: 'signup', key, name, phone, consent: true }));
const member = (name?: string) => addUser(t.db, 'member', 'active', name ? { name } : {});

it('changing all weeks is refused, and changes nothing, when a week was published or used meanwhile', async () => {
  const { ids } = await A('POST', '/events', body(24 * 8, { weeks: 4 })), before = (await A('GET', '/events')).events;
  const from = { id: before[0].id, startsAt: before[0].startsAt };
  await publishDue(t.db, new Date(Date.now() + 30 * 3600e3).toISOString());
  expect((await A('POST', '/events/bulk-edit', { ...body(24 * 8, { price: 20 }), ids, from })).code).toBe('conflict');
  expect((await A('GET', '/events')).events.map((e: any) => [e.startsAt, e.price])).toEqual(before.map((e: any) => [e.startsAt, 15]));
  // A week that somebody left is not offered as editable, so changing the others keeps their dates.
  const m = await member(); await pass(m); await leave(m, ids[0]); await A('POST', `/events/${ids[0]}/state`, { state: 'draft' });
  const later = (await A('GET', '/events')).events.filter((e: any) => e.editable);
  expect(later).toHaveLength(3);
  const start = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jerusalem', dateStyle: 'short', timeStyle: 'short' }).format(new Date(later[0].startsAt)).replace(' ', 'T');
  expect((await A('POST', '/events/bulk-edit', { ...body(0, { startsAt: start, price: 20 }), ids: later.map((e: any) => e.id), from: { id: later[0].id, startsAt: later[0].startsAt } })).changed).toBe(3);
  expect((await A('GET', '/events')).events.map((e: any) => e.startsAt)).toEqual(before.map((e: any) => e.startsAt));
});

it('a fixed member placed less than 24 hours before may still cancel freely', async () => {
  const m = await member(); await pass(m);
  const e = await publish(10);
  expect(await balance(m)).toBe(15);
  expect((await json(call(m.cookie, 'GET', '/api/me/games'))).games[0].mine.freeCancel).toBe(true);
  await leave(m, e);
  expect(await balance(m)).toBe(16);
});
it('after a game is moved, whoever was in may cancel freely; whoever joins later follows the usual rule', async () => {
  const [a, b] = [await member(), await member()]; await pass(a, 'flex'); await pass(b, 'flex');
  const e = await publish(40);
  await call(a.cookie, 'POST', '/api/me/games/' + e, { consent: true });
  await A('PATCH', '/events/' + e, body(20));
  await call(b.cookie, 'POST', '/api/me/games/' + e, { consent: true });
  await leave(a, e); await leave(b, e);
  expect([await balance(a), await balance(b)]).toEqual([8, 7]);
});
it('one phone number holds at most four places in a game, and staff may add more', async () => {
  const e = await publish(20), r = [];
  for (let i = 0; i < 6; i++) r.push((await guest('שם ' + i, e)).ok);
  expect(r).toEqual([true, true, true, true, false, false]);
  expect((await guest('שם 9', e)).message).toContain('ארבע');
  expect((await guest('אחרת', e, '0520000001')).ok).toBe(true);
  expect((await A('POST', `/events/${e}/people`, { name: 'שם 7', phone: '0520000000' })).ok).toBe(true);
});
it('freezing, ending or suspending frees her coming places and returns the entries; she comes back when it ends', async () => {
  const m = await member(); const { id } = await pass(m), e = await publish(100);
  expect((await A('POST', '/passes/' + id, { action: 'freeze' })).released).toBe(1);
  expect([await active(e), await balance(m)]).toEqual([[], 16]);
  await A('POST', '/passes/' + id, { action: 'unfreeze' });
  expect([(await active(e)).length, await balance(m)]).toEqual([1, 15]);
  await A('POST', `/users/${m.id}/status`, { status: 'suspended' });
  expect([await active(e), await balance(m)]).toEqual([[], 16]);
  await A('POST', `/users/${m.id}/status`, { status: 'active' });
  expect((await active(e)).length).toBe(1);
  const o = await member(), p = await pass(o);
  await leave(o, e); // her own choice is respected
  await A('POST', '/passes/' + p.id, { action: 'freeze' }); await A('POST', '/passes/' + p.id, { action: 'unfreeze' });
  expect((await active(e)).length).toBe(1);
});

it('a signed-in member is recognised on the home page; a guest twin is explained', async () => {
  const m = await member('נועה כהן'); await pass(m);
  const e = await publish(20), status = { action: 'status', tokens: [] };
  const mine = await json(call(m.cookie, 'POST', '/api/games/exec', status));
  expect([mine.member, mine.games[0].member]).toEqual([true, 'confirmed']);
  const other = await json(call(null, 'POST', '/api/games/exec', status));
  expect(other).not.toHaveProperty('member'); expect(other.games[0]).not.toHaveProperty('member');
  const n = await member('דנה לוי'); await guest('דנה לוי', e, '0500000000');
  expect((await json(call(n.cookie, 'POST', '/api/me/games/' + e, { consent: true }))).code).toBe('guest_twin');
});
it('adding a member by hand asks first, and then uses her pass', async () => {
  const m = await member('נועה כהן'); await pass(m, 'flex');
  const e = await publish(20), url = `/events/${e}/people`;
  expect(await A('POST', url, { name: 'נועה כהן', phone: '' })).toMatchObject({ code: 'member_match', member: { id: m.id } });
  expect(await active(e)).toEqual([]);
  await A('POST', url, { name: 'נועה כהן', phone: '', userId: m.id });
  expect([(await active(e))[0].track, await balance(m)]).toEqual(['flex', 7]);
  await A('POST', url, { name: 'נועה כהן', phone: '0501111111', asGuest: true });
  expect((await active(e)).map(p => p.track)).toEqual(['flex', 'single']);
});
it('eight fixed members: one who used all her games can renew, a frozen one still counts, a ninth is refused', async () => {
  const eight = []; for (let i = 0; i < 8; i++) { const m = await member(); eight.push({ ...m, pass: (await pass(m)).id }); }
  const ninth = await member();
  expect((await pass(ninth)).code).toBe('full');
  await A('POST', '/passes/' + eight[1]!.pass, { action: 'freeze' });
  await t.db.prepare("UPDATE passes SET expires_at = '2020-01-01' WHERE id = ?").bind(eight[1]!.pass).run();
  expect((await pass(ninth)).code).toBe('full');
  expect((await pass(eight[2]!)).ok).toBe(true); // renews early, keeps what is left
  const e = await publish(100);
  expect((await active(e)).length).toBe(7); // two passes, one place
  await A('POST', '/passes/' + eight[0]!.pass, { action: 'correct', delta: -15, note: 'שיחקה' });
  expect((await pass(ninth)).ok).toBe(true);
});
it('a game that did not take place can be cancelled for two weeks after it', async () => {
  const m = await member(); await pass(m);
  const e = await publish(100), shift = (d: number) => t.db.prepare("UPDATE events SET starts_at = ?, ends_at = ?, closes_at = '2020', opens_at = '2019', flex_opens_at = '2018' WHERE id = ?")
    .bind(new Date(Date.now() - d * 86400e3 - 1000).toISOString(), new Date(Date.now() - d * 86400e3).toISOString(), e).run();
  await shift(15);
  expect((await A('POST', `/events/${e}/state`, { state: 'cancelled' })).ok).toBe(false);
  await shift(1);
  expect((await A('POST', `/events/${e}/state`, { state: 'cancelled' })).ok).toBe(true);
  expect(await balance(m)).toBe(16);
});
it('deleting an account keeps its payment in the report', async () => {
  const m = await member(); await pass(m);
  const day = local(0).slice(0, 10), income = async () => { const { totals: x } = await A('GET', `/reports?from=${day}&to=${day}`); return [x.passIncome, x.passesPaid]; };
  expect(await income()).toEqual([240, 1]);
  await call(m.cookie, 'DELETE', '/api/me');
  expect(await income()).toEqual([240, 1]);
  expect(JSON.stringify((await t.db.prepare('SELECT * FROM past_payments').all()).results)).not.toContain(m.id);
});
it('one guest in three games is still one player after her details are removed', async () => {
  for (let i = 1; i <= 3; i++) {
    await t.db.prepare(`INSERT INTO events (id, title, starts_at, ends_at, capacity, min_players, fixed_quota, price, state, flex_opens_at, opens_at, free_cancel_until, closes_at)
      VALUES (?1, 'x', ?2, ?3, 12, 8, 8, 15, 'published', '2020', '2020', '2020', ?2)`).bind('o' + i, `2025-01-0${i}T18:00:00.000Z`, `2025-01-0${i}T20:00:00.000Z`).run();
    for (const n of ['אחת', 'שתיים']) await t.db.prepare("INSERT INTO registrations (id, event_id, name, phone, track, status, created_at) VALUES (?, ?, ?, '0520000000', 'single', 'confirmed', '')").bind(n + i, 'o' + i, n).run();
  }
  const count = async () => (await A('GET', '/reports?from=2025-01-01&to=2025-01-31')).totals.people;
  expect(await count()).toBe(2);
  await A('PUT', '/settings', { retentionMonths: 6 });
  await purge(t.db, new Date().toISOString());
  expect(await count()).toBe(2);
  expect((await t.db.prepare('SELECT count(phone) AS n FROM registrations').first<any>()).n).toBe(0);
});
it('smaller ones: payments hidden from moderators, larger quota places members, a second game at the same time is noticed', async () => {
  const mod = await addUser(t.db, 'moderator'), m = await member(); await pass(m);
  const e = await publish(100, { fixedQuota: 0 });
  await guest('אורחת', await publish(20));
  expect((await json(call(mod.cookie, 'GET', '/api/admin/events/' + e))).people).toEqual([]);
  await A('PATCH', '/events/' + e, body(100, { fixedQuota: 8 }));
  const seen = (await json(call(mod.cookie, 'GET', '/api/admin/events/' + e))).people;
  expect(seen).toHaveLength(1); expect(seen[0]).not.toHaveProperty('paid');
  expect((await A('POST', '/events', body(101, { allowOverlap: false }))).code).toBe('overlap');
  expect((await A('POST', '/events', body(100 - 7 * 24 + 14 * 24, { allowOverlap: false, weeks: 2 }))).ok).toBe(true);
});
