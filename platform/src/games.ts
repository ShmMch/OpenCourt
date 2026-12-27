import { Hono } from 'hono';
import { z } from 'zod';
import { demo } from './demo';
import { isHuman, NOT_HUMAN, siteKey } from './human';
import { fail, limit, nameField, phoneField, readBody, sameOrigin, visitor, type App } from './http';
import { cancel, counts, hashToken, positions, register, type Event, type RegisterResult } from './registrations';

export const REASONS: Record<Exclude<RegisterResult, { ok: true }>['reason'], string> = {
  missing: 'המשחק לא נמצא.', cancelled: 'המשחק בוטל.', closed: 'ההרשמה כבר נסגרה.',
  early: 'ההרשמה עוד לא נפתחה.', duplicate: 'כבר יש הרשמה כזו למשחק. אם נרשמת דרך החשבון, היא מופיעה בעמוד "החשבון שלי".',
  guest_twin: 'כבר יש הרשמה עם השם והטלפון שלך, שנעשתה בדף הבית. כדי להירשם דרך החשבון, קודם צריך לבטל אותה שם.',
  too_many: 'כבר נרשמו למשחק הזה ארבע שחקניות עם מספר הטלפון הזה. שחקנית נוספת צריכה להירשם עם הטלפון שלה.'
};

/** One line about the current stage, or nothing when the card already says it all. */
export function stage(e: Event, now: string): string | null {
  if (e.state === 'cancelled') return 'המשחק בוטל. נעדכן בקבוצה על המשחק הבא.';
  if (now >= e.flex_opens_at && now < e.opens_at) return 'פתוח כעת לבעלות מנוי או כרטיסייה, דרך עמוד החשבון.';
  return null;
}

// The home page keeps using js/app.js, so this answers in the shape that the Google service had.
// Guests only: members register from their account page. Tokens travel in the body, never in the address.
export const games = new Hono<App>();
games.use(sameOrigin, limit('API_LIMITER', 'games'));

games.use(async (c, next) => {
  if (!c.env.DB) return c.env.APP_ENV === 'production' ? c.notFound() : demo.fetch(new Request(new URL('/exec', c.req.url), c.req.raw));
  await next();
});

const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('status'), tokens: z.array(z.string().max(200)).max(20) }),
  z.object({ action: z.literal('signup'), key: z.string().max(64), name: z.string().max(60), phone: z.string().max(25), consent: z.literal(true), website: z.string().max(200).optional(), turnstile: z.string().max(2048).optional() }),
  z.object({ action: z.literal('cancel'), token: z.string().max(200) })
]);

games.post('/exec', async (c, next) => {
  const b = await readBody(c, Body);
  if (!b) return fail(c, 400, 'invalid', 'הבקשה לא תקינה.');
  const db = c.env.DB!, now = new Date().toISOString();

  if (b.action === 'status') {
    const { results: events } = await db.prepare("SELECT * FROM events WHERE state <> 'draft' AND ends_at > ? ORDER BY starts_at LIMIT 6").bind(now).all<Event>();
    const ids = events.map(e => e.id), n = await counts(db, ids);
    const mineMap: Record<string, number | null> = Object.fromEntries(b.tokens.map(t => [t, null]));
    if (b.tokens.length) {
      const hashes = new Map(await Promise.all(b.tokens.map(async t => [await hashToken(t), t] as const)));
      const { results } = await db.prepare(`SELECT id, token_hash FROM registrations WHERE token_hash IN (${[...hashes].map(() => '?').join(',')})`)
        .bind(...hashes.keys()).all<{ id: string; token_hash: string }>();
      const pos = results.length ? await positions(db, ids) : new Map();
      for (const r of results) mineMap[hashes.get(r.token_hash)!] = pos.get(r.id)?.pos ?? null;
    }
    const who = await visitor(c), places = who && ids.length ? (await db.prepare(`SELECT event_id, status FROM registrations WHERE user_id = ? AND status <> 'cancelled' AND event_id IN (${ids.map(() => '?').join(',')})`)
      .bind(who.id, ...ids).all<{ event_id: string; status: string }>()).results : [];
    return c.json({
      ok: true, mineMap, ...(who ? { member: true } : {}), turnstile: siteKey(c.env),
      games: events.map(e => ({
        key: e.id, title: e.title, place: e.place, mapUrl: e.map_url, when: e.starts_at, max: e.capacity, min: e.min_players, openAt: e.opens_at,
        closeAt: e.closes_at, cancelBy: e.closes_at, cancelled: e.state === 'cancelled', stage: stage(e, now), ...n.get(e.id),
        ...(who ? { member: places.find(p => p.event_id === e.id)?.status ?? null } : {})
      }))
    });
  }

  if (b.action === 'signup') {
    const limited = await limit('AUTH_LIMITER', 'signup')(c, async () => {});
    if (limited) return limited;
    if (b.website) return c.json({ ok: false, message: 'ההרשמה לא הצליחה.' }); // hidden field: a robot filled it
    const name = nameField.safeParse(b.name), phone = phoneField.safeParse(b.phone);
    if (!name.success) return c.json({ ok: false, message: 'נא להזין שם.' });
    if (!phone.success || !phone.data) return c.json({ ok: false, message: 'נא להזין מספר נייד ישראלי, למשל 050-1234567.' });
    if (!(await isHuman(c, b.turnstile, 'signup'))) return c.json({ ok: false, message: NOT_HUMAN });
    const token = [...crypto.getRandomValues(new Uint8Array(24))].map(x => x.toString(16).padStart(2, '0')).join('');
    const r = await register(db, b.key, { userId: null, name: name.data, phone: phone.data, tokenHash: await hashToken(token) }, now);
    if (!r.ok) return c.json({ ok: false, message: REASONS[r.reason] });
    return c.json({ ok: true, key: b.key, token, mine: (await positions(db, [b.key])).get(r.id)?.pos, ...(await counts(db, [b.key])).get(b.key) });
  }

  const reg = await db.prepare("SELECT id, event_id FROM registrations WHERE token_hash = ? AND status <> 'cancelled'").bind(await hashToken(b.token)).first<{ id: string; event_id: string }>();
  if (!reg) return c.json({ ok: false, message: 'ההרשמה לא נמצאה, או שכבר בוטלה.' });
  if (!(await cancel(db, reg.id, reg.event_id, now))) return c.json({ ok: false, message: 'זמן הביטול עבר.' });
  return c.json({ ok: true, ...(await counts(db, [reg.event_id])).get(reg.event_id) });
});
