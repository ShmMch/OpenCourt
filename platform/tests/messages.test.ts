import { afterEach, beforeEach, expect, it } from 'vitest';
import { addUser, caller, makeEnv } from './helpers';

let t: Awaited<ReturnType<typeof makeEnv>>, call: ReturnType<typeof caller>, admin: { id: string; cookie: string };
beforeEach(async () => { t = await makeEnv(); call = caller(t.env); admin = await addUser(t.db, 'admin'); });
afterEach(() => t.dispose());
const json = async (r: Response | Promise<Response>) => (await r).json() as Promise<any>;
const send = (body: object) => call(admin.cookie, 'POST', '/api/admin/messages', { id: crypto.randomUUID(), body: 'הודעה', ...body });
const inbox = async (u: { cookie: string }) => (await json(call(u.cookie, 'GET', '/api/me/messages'))).messages as any[];
const site = async () => (await json(call(null, 'GET', '/api/notices'))).notices;
const local = (h: number) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jerusalem', dateStyle: 'short', timeStyle: 'short' }).format(Date.now() + h * 3600e3).replace(' ', 'T');
async function game(capacity = 2) {
  const { id } = await json(call(admin.cookie, 'POST', '/api/admin/events', body(capacity)));
  await call(admin.cookie, 'POST', `/api/admin/events/${id}/state`, { state: 'published' });
  return id as string;
}
const body = (capacity: number, over = {}) => ({ title: 'משחק', place: 'אולם', mapUrl: '', startsAt: local(20), minutes: 90, capacity, minPlayers: 2, fixedQuota: 0, price: 15, flexHours: 48, openHours: 24, freeCancelHours: 24, closeMinutes: 30, autoPromote: true, allowOverlap: true, ...over });
const join = (u: { cookie: string }, e: string) => call(u.cookie, 'POST', '/api/me/games/' + e, { consent: true });

it('a message to all reaches active members once, even when it is sent twice at the same moment', async () => {
  const a = await addUser(t.db, 'member'), p = await addUser(t.db, 'member', 'pending'), id = crypto.randomUUID();
  await Promise.all([send({ id, audience: 'all' }), send({ id, audience: 'all' }), send({ id, audience: 'all' })]);
  await send({ id, audience: 'all' });
  expect((await inbox(a)).map(m => [m.body, m.isNew])).toEqual([['הודעה', true]]);
  expect(await inbox(p)).toEqual([]);
  expect((await t.db.prepare("SELECT count(*) AS n FROM audit_logs WHERE action = 'message.sent'").first<any>()).n).toBe(1);
});
it('a personal message is seen only by its recipient, and reading affects only her own', async () => {
  const a = await addUser(t.db, 'member'), b = await addUser(t.db, 'member');
  expect(await json(send({ audience: 'user', targetId: a.id, body: 'אישי' }))).toMatchObject({ ok: true, sent: 1 });
  await send({ audience: 'all' });
  expect((await inbox(b)).map(m => m.body)).toEqual(['הודעה']);
  const mine = await inbox(a);
  expect(mine.map(m => m.body)).toEqual(['הודעה', 'אישי']);
  await call(b.cookie, 'POST', '/api/me/messages/read', { upTo: 9999 });
  expect((await inbox(a)).every(m => m.isNew)).toBe(true);
  await call(a.cookie, 'POST', '/api/me/messages/read', { upTo: mine[1].id });
  expect((await inbox(a)).map(m => m.isNew)).toEqual([true, false]);
  expect((await call(null, 'GET', '/api/me/messages')).status).toBe(401);
  await call(a.cookie, 'DELETE', '/api/me');
  expect((await t.db.prepare("SELECT count(*) AS n FROM announcements WHERE body = 'אישי'").first<any>()).n).toBe(0);
});
it('a message to a game reaches its members and says how many guests it misses', async () => {
  const a = await addUser(t.db, 'member'), b = await addUser(t.db, 'member'), e = await game(5);
  await join(a, e);
  await call(null, 'POST', '/api/games/exec', { action: 'signup', key: e, name: 'אורחת', phone: '0500000000', consent: true });
  expect(await json(send({ audience: 'event', targetId: e }))).toMatchObject({ sent: 1, guests: 1 });
  expect((await inbox(a))[0].game.title).toBe('משחק');
  expect(await inbox(b)).toEqual([]);
});
it('a home page notice is public until its time, and disappears when withdrawn', async () => {
  await send({ audience: 'site', body: 'עבר ל־20:30', until: local(2) });
  await send({ audience: 'all', body: 'לא לציבור' });
  expect(await site()).toEqual(['עבר ל־20:30']);
  const list = (await json(call(admin.cookie, 'GET', '/api/admin/messages'))).messages, id = list.find((m: any) => m.audience === 'site').id;
  await t.db.prepare("UPDATE announcements SET expires_at = '2020-01-01T00:00:00.000Z' WHERE id = ?").bind(id).run();
  expect(await site()).toEqual([]);
  await send({ audience: 'site', body: 'שנייה', until: local(2) });
  const second = (await json(call(admin.cookie, 'GET', '/api/admin/messages'))).messages.find((m: any) => m.body === 'שנייה');
  expect((await call(admin.cookie, 'DELETE', '/api/admin/messages/' + second.id)).status).toBe(200);
  expect(await site()).toEqual([]);
  expect(await json(caller({ ...t.env, DB: undefined } as never)(null, 'GET', '/api/notices'))).toEqual({ ok: true, notices: [] });
});
it('a withdrawn message leaves every inbox', async () => {
  const a = await addUser(t.db, 'member'), id = crypto.randomUUID();
  await send({ id, audience: 'all' });
  await call(admin.cookie, 'DELETE', '/api/admin/messages/' + id);
  expect(await inbox(a)).toEqual([]);
});
it.each([['empty', { audience: 'all', body: ' ' }, 400], ['too long', { audience: 'all', body: 'א'.repeat(1001) }, 400], ['notice without an end', { audience: 'site', until: '' }, 400],
  ['notice that already ended', { audience: 'site', until: '2020-01-01T10:00' }, 400], ['unknown member', { audience: 'user', targetId: 'x' }, 404], ['unknown game', { audience: 'event', targetId: 'x' }, 404]])('refuses: %s', async (_, b, status) => {
  expect((await send(b)).status).toBe(status);
  expect((await t.db.prepare('SELECT count(*) AS n FROM announcements').first<any>()).n).toBe(0);
});
it('members hear about promotion, a new time and a cancelled game, once each', async () => {
  const people = []; for (let i = 0; i < 4; i++) people.push(await addUser(t.db, 'member'));
  const [a, b, c, d] = people as [typeof admin, typeof admin, typeof admin, typeof admin], e = await game(2);
  for (const p of people) await join(p, e);
  await call(a.cookie, 'DELETE', '/api/me/games/' + e);
  const kinds = async (u: typeof admin) => (await inbox(u)).map(m => m.kind);
  expect([await kinds(a), await kinds(b), await kinds(c), await kinds(d)]).toEqual([[], [], ['promoted'], []]);
  await call(admin.cookie, 'PATCH', '/api/admin/events/' + e, body(2, { price: 20 }));
  expect(await kinds(b)).toEqual([]); // price alone is not a change of time or place
  await call(admin.cookie, 'PATCH', '/api/admin/events/' + e, body(2, { price: 20, place: 'אולם אחר' }));
  for (let i = 0; i < 2; i++) await call(admin.cookie, 'POST', `/api/admin/events/${e}/state`, { state: 'cancelled' });
  expect([await kinds(a), await kinds(b), await kinds(c), await kinds(d)]).toEqual([[], ['event_cancelled', 'event_changed'], ['event_cancelled', 'event_changed', 'promoted'], ['event_cancelled', 'event_changed']]);
});
