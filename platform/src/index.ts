import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { secureHeaders } from 'hono/secure-headers';
import { demo } from './demo';

export type Env = {
  ASSETS: Fetcher;
  APP_ENV: 'development' | 'preview' | 'staging' | 'production';
};

const app = new Hono<{ Bindings: Env }>();

app.use('/api/*', secureHeaders({
  contentSecurityPolicy: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
  xFrameOptions: 'DENY'
}));
app.use('/api/*', async (c, next) => {
  await next();
  c.header('Cache-Control', 'no-store');
});
app.use('/api/*', bodyLimit({
  maxSize: 16 * 1024,
  onError: c => c.json({ ok: false, code: 'too_large', message: 'הבקשה גדולה מדי.' }, 413)
}));

app.get('/api/health', c => c.json({ ok: true, env: c.env.APP_ENV }));

// Fake sign-up service. Only the listed environments get it: a missing or wrong APP_ENV means no demo data.
app.use('/api/demo/*', async (c, next) => {
  if (!['development', 'preview', 'staging'].includes(c.env.APP_ENV)) return c.notFound();
  await next();
});
app.route('/api/demo', demo);

app.notFound(c => c.req.path.startsWith('/api/')
  ? c.json({ ok: false, code: 'not_found', message: 'לא נמצא.' }, 404)
  : c.env.ASSETS.fetch(c.req.raw));

app.onError((err, c) => {
  // Log the cause, never the request body: it can hold names and phone numbers.
  console.error(JSON.stringify({ msg: 'unhandled_error', path: c.req.path, error: err.message }));
  return c.json({ ok: false, code: 'internal', message: 'משהו השתבש. נסי שוב בעוד רגע.' }, 500);
});

export default app;
