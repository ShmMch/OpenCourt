import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { secureHeaders } from 'hono/secure-headers';
import { admin } from './admin';
import { getAuth } from './auth';
import { demo } from './demo';
import { accountsReady, type AccountsEnv, type Env } from './env';
import { fail, limit, needAccounts, sameOrigin, type App } from './http';
import { me } from './me';
import { cleanup } from './users';

export const app = new Hono<App>();

app.use('/api/*', secureHeaders({
  contentSecurityPolicy: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
  xFrameOptions: 'DENY'
}));
app.use('/api/*', async (c, next) => {
  await next();
  c.header('Cache-Control', 'no-store');
});
app.use('/api/*', bodyLimit({ maxSize: 16 * 1024, onError: c => fail(c, 413, 'too_large', 'הבקשה גדולה מדי.') }));

app.get('/api/health', c => c.json({ ok: true, env: c.env.APP_ENV, accounts: accountsReady(c.env) }));

// Fake sign-up service. Only the listed environments get it: a missing or wrong APP_ENV means no demo data.
app.use('/api/demo/*', async (c, next) => {
  if (!['development', 'preview', 'staging'].includes(c.env.APP_ENV)) return c.notFound();
  await next();
});
app.route('/api/demo', demo);

// Only three of better-auth's routes are reachable. Its other endpoints are not exposed.
app.use('/api/auth/*', sameOrigin, limit('AUTH_LIMITER'), needAccounts);
app.post('/api/auth/google', c => getAuth(c.env as AccountsEnv, new URL(c.req.url).origin).api.signInSocial({
  body: { provider: 'google', callbackURL: '/account', errorCallbackURL: '/account', disableRedirect: true },
  headers: c.req.raw.headers,
  asResponse: true
}));
app.on(['GET'], '/api/auth/callback/google', c => getAuth(c.env as AccountsEnv, new URL(c.req.url).origin).handler(c.req.raw));
app.post('/api/auth/sign-out', c => getAuth(c.env as AccountsEnv, new URL(c.req.url).origin).handler(c.req.raw));

app.use('/api/me', sameOrigin, limit('API_LIMITER'));
app.route('/api/me', me);
app.use('/api/admin/*', sameOrigin, limit('API_LIMITER'));
app.route('/api/admin', admin);

app.notFound(c => c.req.path.startsWith('/api/') ? fail(c, 404, 'not_found', 'לא נמצא.') : c.env.ASSETS.fetch(c.req.raw));

app.onError((err, c) => {
  // Log the cause, never the request body: it can hold names and phone numbers.
  console.error(JSON.stringify({ msg: 'unhandled_error', path: c.req.path, error: err.message }));
  return fail(c, 500, 'internal', 'משהו השתבש. נסי שוב בעוד רגע.');
});

export default {
  fetch: app.fetch,
  async scheduled(_event, env) { if (env.DB) await cleanup(env.DB); }
} satisfies ExportedHandler<Env>;
