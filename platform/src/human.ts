import type { Context } from 'hono';
import type { Env } from './env';
import type { App } from './http';

export const NOT_HUMAN = 'לא הצלחנו לוודא שאת לא רובוט. רענני את הדף ונסי שוב.';

/** Public key for the page, or null while the robot check is not set up. */
export const siteKey = (e: Env) => (e.TURNSTILE_SITE_KEY && e.TURNSTILE_SECRET ? e.TURNSTILE_SITE_KEY : null);

/** Cloudflare Turnstile. Production refuses everyone until it is set up; other environments work without it. */
export async function isHuman(c: Context<App>, token: string | undefined, action: string): Promise<boolean> {
  if (!siteKey(c.env)) return c.env.APP_ENV !== 'production';
  if (!token || token.length > 2048) return false;
  try {
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST', signal: AbortSignal.timeout(10_000),
      body: new URLSearchParams({ secret: c.env.TURNSTILE_SECRET!, response: token, remoteip: c.req.header('cf-connecting-ip') ?? '' })
    });
    if (!r.ok) throw new Error(`siteverify ${r.status}`);
    const d = await r.json<{ success: boolean; action?: string; hostname?: string }>();
    return d.success === true && d.action === action && d.hostname === new URL(c.req.url).hostname;
  } catch (e) {
    console.error(JSON.stringify({ msg: 'turnstile_failed', error: (e as Error).message }));
    return false;
  }
}
