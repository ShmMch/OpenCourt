import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cancel, cancelEvent, promote, register, reserveFixed, settleEvent } from '../src/registrations';
import { addMonths, hoursBefore, israelToUtc } from '../src/time';
import { addUser, makeEnv } from './helpers';

const START = '2027-01-10T18:00:00.000Z';
const at = (hoursToGame: number, seconds = 0) => new Date(Date.parse(hoursBefore(START, hoursToGame)) + seconds * 1000).toISOString();
let t: Awaited<ReturnType<typeof makeEnv>>;
beforeEach(async () => { t = await makeEnv(); });
afterEach(() => t.dispose());

let n = 0;
async function game(over: Record<string, unknown> = {}) {
  const id = `g${++n}`, start = (over.starts_at as string) ?? START;
  const cols = { id, title: 'משחק', starts_at: start, ends_at: hoursBefore(start, -2), capacity: 12, min_players: 8, fixed_quota: 8, price: 15, state: 'published',
    flex_opens_at: hoursBefore(start, 48), opens_at: hoursBefore(start, 24), free_cancel_until: hoursBefore(start, 24), closes_at: hoursBefore(start, 0.5), ...over };
  await t.db.prepare(`INSERT INTO events (${Object.keys(cols)}) VALUES (${Object.keys(cols).map(() => '?')})`).bind(...Object.values(cols)).run();
  return id;
}
async function holder(kind: 'fixed' | 'flex', entries = kind === 'fixed' ? 16 : 8, over: Record<string, unknown> = {}) {
  const u = await addUser(t.db, 'member'), id = `p${++n}`, created = `2027-01-01T00:00:00.${String(n % 1000).padStart(3, '0')}Z`;
  const cols = { id, user_id: u.id, kind, entries, price: 0, starts_at: '2027-01-01T00:00:00.000Z', expires_at: '2027-07-01T00:00:00.000Z', created_at: created, ...over };
  await t.db.prepare(`INSERT INTO passes (${Object.keys(cols)}) VALUES (${Object.keys(cols).map(() => '?')})`).bind(...Object.values(cols)).run();
  await t.db.prepare("INSERT INTO pass_entries (id, pass_id, delta, reason, created_at) VALUES (?, ?, ?, 'bought', ?)").bind(id, id, entries, created).run();
  return { userId: u.id, pass: id, name: u.id, phone: null, tokenHash: null };
}
const guest = (i: number | string) => ({ userId: null, name: `אורחת ${i}`, phone: `05${String(++n).padStart(8, '0')}`, tokenHash: `h${n}` });
const balance = async (pass: string) => (await t.db.prepare('SELECT sum(delta) AS n FROM pass_entries WHERE pass_id = ?').bind(pass).first<any>()).n;
const rows = async (g: string) => (await t.db.prepare('SELECT * FROM registrations WHERE event_id = ? ORDER BY seq').bind(g).all<any>()).results;
const get = async (id: string) => t.db.prepare('SELECT * FROM registrations WHERE id = ?').bind(id).first<any>();
const ok = (r: any): string => { expect(r).toMatchObject({ ok: true }); return r.id; };
const fill = async (g: string, k: number, now = at(23)) => { const ids = []; for (let i = 0; i < k; i++) ids.push(ok(await register(t.db, g, guest(`${g}-${i}`), now))); return ids; };

describe('capacity and queue', () => {
  it('50 simultaneous sign-ups for 12 places: 12 enter, 38 wait, in order of arrival', async () => {
    const g = await game();
    const res = await Promise.all(Array.from({ length: 50 }, (_, i) => register(t.db, g, guest(i), at(23))));
    expect(res.every(r => r.ok)).toBe(true);
    const all = await rows(g);
    expect(all.map(r => r.status)).toEqual([...Array(12).fill('confirmed'), ...Array(38).fill('waiting')]);
  });
  it('one place, two people cancel and join at once: never more than the capacity', async () => {
    const g = await game({ capacity: 2, fixed_quota: 0 }), [a, b] = await fill(g, 4);
    await Promise.all([cancel(t.db, a!, g, at(5)), ...Array.from({ length: 10 }, (_, i) => register(t.db, g, guest(`n${i}`), at(5))), cancel(t.db, b!, g, at(5))]);
    const all = await rows(g);
    expect(all.filter(r => r.status === 'confirmed').map(r => r.name)).toEqual([`אורחת ${g}-2`, `אורחת ${g}-3`]);
  });
  it('the first in line gets the free place, not a newcomer', async () => {
    const g = await game({ capacity: 2, fixed_quota: 0, auto_promote: 0 }), ids = await fill(g, 4);
    await cancel(t.db, ids[0]!, g, at(5));
    expect((await get(ids[2]!)).status).toBe('waiting'); // manual mode
    expect((await get(ok(await register(t.db, g, guest('late'), at(5))))).status).toBe('waiting');
    expect(await promote(t.db, ids[3]!, g, at(5))).toBe(true);
    expect(await promote(t.db, ids[2]!, g, at(5))).toBe(false); // full again
  });
  it('more places let the queue in; nobody is promoted after registration closed', async () => {
    const g = await game({ capacity: 2, fixed_quota: 0 }), ids = await fill(g, 4);
    await t.db.prepare('UPDATE events SET capacity = 3 WHERE id = ?').bind(g).run();
    await settleEvent(t.db, g, at(5));
    expect((await get(ids[2]!)).status).toBe('confirmed');
    expect(await cancel(t.db, ids[0]!, g, at(0.4), 'keep')).toBe(true);
    expect((await get(ids[3]!)).status).toBe('waiting');
  });
  it('the same person cannot hold two places, and can return after cancelling', async () => {
    const g = await game(), me = guest('same');
    const id = ok(await register(t.db, g, me, at(20)));
    expect(await register(t.db, g, { ...me, tokenHash: 'other' }, at(20))).toEqual({ ok: false, reason: 'duplicate' });
    await cancel(t.db, id, g, at(10));
    ok(await register(t.db, g, { ...me, tokenHash: 'again' }, at(9)));
  });
});

describe('opening times', () => {
  it.each([['single', 24], ['flex', 48]] as const)('%s opens exactly %i hours before and closes 30 minutes before', async (track, h) => {
    const g = await game(), who = track === 'flex' ? await holder('flex') : guest('w');
    expect(await register(t.db, g, who, at(h, -1))).toEqual({ ok: false, reason: 'early' });
    expect((await get(ok(await register(t.db, g, who, at(h))))).track).toBe(track);
    expect(await register(t.db, g, guest('x'), at(0.5))).toEqual({ ok: false, reason: 'closed' });
    ok(await register(t.db, g, guest('x'), at(0.5, -1)));
  });
  it.each([
    ['frozen', { status: 'frozen' }], ['ended', { status: 'ended' }], ['expired before the game', { expires_at: '2027-01-10T17:00:00.000Z' }]
  ])('a pass that is %s gives no early entry', async (_, over) => {
    expect(await register(t.db, await game(), await holder('flex', 8, over), at(40))).toEqual({ ok: false, reason: 'early' });
  });
  it('draft and cancelled games accept nobody', async () => {
    expect(await register(t.db, await game({ state: 'draft' }), guest(1), at(5))).toEqual({ ok: false, reason: 'missing' });
    expect(await register(t.db, await game({ state: 'cancelled' }), guest(1), at(5))).toEqual({ ok: false, reason: 'cancelled' });
    expect(await register(t.db, 'nope', guest(1), at(5))).toEqual({ ok: false, reason: 'missing' });
  });
});

describe('entries of a pass', () => {
  it('one entry is used on sign-up; it returns up to 24 hours before and not one second later', async () => {
    const early = await holder('flex'), late = await holder('flex'), g = await game();
    const a = ok(await register(t.db, g, early, at(47))), b = ok(await register(t.db, g, late, at(47)));
    expect([await balance(early.pass), await balance(late.pass)]).toEqual([7, 7]);
    expect(await cancel(t.db, a, g, at(24))).toBe(true);
    expect(await cancel(t.db, b, g, at(24, 1))).toBe(true);
    expect([await balance(early.pass), await balance(late.pass)]).toEqual([8, 7]);
  });
  it('cancelling twice at once returns one entry', async () => {
    const h = await holder('flex'), g = await game(), id = ok(await register(t.db, g, h, at(40)));
    const r = await Promise.all([1, 2, 3].map(() => cancel(t.db, id, g, at(30))));
    expect(r.filter(Boolean)).toHaveLength(1);
    expect(await balance(h.pass)).toBe(8);
  });
  it('the last entry cannot pay for two games', async () => {
    const h = await holder('flex', 1), [g1, g2] = [await game(), await game()];
    const r = await Promise.all([g1, g2].map(g => register(t.db, g, h, at(40))));
    expect(r.filter(x => x.ok)).toHaveLength(1);
    expect(await balance(h.pass)).toBe(0);
  });
  it('waiting is free; promotion uses the entry, and late promotion can still cancel without losing it', async () => {
    const g = await game({ capacity: 2, fixed_quota: 0 }), h = await holder('flex');
    const [first] = await fill(g, 2), id = ok(await register(t.db, g, h, at(22)));
    expect(await balance(h.pass)).toBe(8);
    await cancel(t.db, first!, g, at(3));
    expect((await get(id)).status).toBe('confirmed');
    expect(await balance(h.pass)).toBe(7);
    expect(await cancel(t.db, id, g, at(0.5))).toBe(false);
    expect(await cancel(t.db, id, g, at(0.5, -1))).toBe(true);
    expect(await balance(h.pass)).toBe(8);
  });
  it('someone whose last entry was spent elsewhere keeps the place as a single game', async () => {
    const g = await game({ capacity: 2, fixed_quota: 0 }), other = await game(), h = await holder('flex', 1);
    const [first] = await fill(g, 2), id = ok(await register(t.db, g, h, at(22)));
    ok(await register(t.db, other, h, at(21)));
    await cancel(t.db, first!, g, at(20));
    expect(await get(id)).toMatchObject({ status: 'confirmed', track: 'single', pass_id: null });
    expect(await balance(h.pass)).toBe(0);
  });
  it('cancelling the game returns every entry, late cancellations included', async () => {
    const g = await game(), a = await holder('flex'), b = await holder('flex');
    ok(await register(t.db, g, a, at(40)));
    await cancel(t.db, ok(await register(t.db, g, b, at(40))), g, at(10));
    expect(await balance(b.pass)).toBe(7);
    expect(await cancelEvent(t.db, g, at(2))).toBe(true);
    expect(await cancelEvent(t.db, g, at(2))).toBe(false);
    expect([await balance(a.pass), await balance(b.pass)]).toEqual([8, 8]);
  });
});

describe('fixed track', () => {
  it('reserves up to the quota, oldest pass first, once', async () => {
    const hs = []; for (let i = 0; i < 9; i++) hs.push(await holder('fixed'));
    const g = await game();
    await Promise.all([reserveFixed(t.db, g, at(200)), reserveFixed(t.db, g, at(200))]);
    const all = await rows(g);
    expect(all.map(r => r.user_id)).toEqual(hs.slice(0, 8).map(h => h.userId));
    expect(all.every(r => r.status === 'confirmed' && r.track === 'fixed')).toBe(true);
    expect([await balance(hs[0]!.pass), await balance(hs[8]!.pass)]).toEqual([15, 16]);
  });
  it('does not bring back someone who gave up her place, and skips frozen or empty passes', async () => {
    const a = await holder('fixed'), g = await game();
    await holder('fixed', 16, { status: 'frozen' });
    const c = await holder('fixed', 1);
    await t.db.prepare("INSERT INTO pass_entries (id, pass_id, delta, reason, created_at) VALUES ('x', ?, -1, 'corrected', '')").bind(c.pass).run();
    await reserveFixed(t.db, g, at(200));
    const [r] = await rows(g);
    await cancel(t.db, r.id, g, at(100));
    await reserveFixed(t.db, g, at(90));
    expect((await rows(g)).map(x => [x.user_id, x.status])).toEqual([[a.userId, 'cancelled']]);
    expect(await balance(a.pass)).toBe(16);
  });
  it('never takes more than the free places', async () => {
    const g = await game({ capacity: 3, fixed_quota: 3 });
    await fill(g, 2);
    for (let i = 0; i < 3; i++) await holder('fixed');
    await reserveFixed(t.db, g, at(20));
    expect((await rows(g)).filter(r => r.status === 'confirmed')).toHaveLength(3);
  });
});

describe('time in Israel', () => {
  it.each([['2026-12-27T20:00', '2026-12-27T18:00:00.000Z'], ['2027-07-01T20:00', '2027-07-01T17:00:00.000Z'],
    ['2027-03-26T01:30', '2027-03-25T23:30:00.000Z'], ['2027-03-26T03:30', '2027-03-26T00:30:00.000Z'],
    ['2027-02-31T20:00', null], ['2027-01-01T25:00', null], ['x', null]])('%s', (a, b) => expect(israelToUtc(a)).toBe(b));
  it('adds months without jumping over a short one', () => expect(addMonths('2026-08-31T10:00:00.000Z', 6)).toBe('2027-02-28T10:00:00.000Z'));
});
