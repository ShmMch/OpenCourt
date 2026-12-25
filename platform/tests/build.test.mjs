import { mkdtemp, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { assertNoInlineHandlers, build, inlineScriptHashes, useOwnApi } from '../scripts/build.mjs';

const root = path.resolve(import.meta.dirname, '../..');
const out = {};
beforeAll(async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'oc-'));
  for (const t of ['staging', 'production']) out[t] = await build(t, { out: path.join(dir, t) });
});
const read = (t, f) => readFile(path.join(out[t], f), 'utf8');

describe('production build', () => {
  it('ships the existing site byte for byte', async () => {
    for (const f of ['index.html', 'css/style.css', 'js/app.js', 'js/content.js', 'img/logo.webp', 'img/qr.png', 'img/favicon.png'])
      expect(await readFile(path.join(out.production, f)), f).toEqual(await readFile(path.join(root, f)));
  });
  it('publishes nothing but the site', async () => {
    expect((await readdir(out.production)).sort()).toEqual(['404.html', '_headers', 'account.html', 'admin.html', 'app', 'css', 'img', 'index.html', 'js', 'tracks.html']);
  });
  it('allows the live sign-up service and search engines', async () => {
    const h = await read('production', '_headers');
    expect(h).toContain('https://script.google.com');
    expect(h).not.toContain('noindex');
    for (const hash of inlineScriptHashes(await read('production', 'index.html'))) expect(h).toContain(hash);
  });
});

describe('staging build', () => {
  it('cannot reach the live sign-up service', async () => {
    for (const f of ['index.html', 'js/app.js']) expect(await read('staging', f), f).not.toContain('script.google.com/macros');
    const h = await read('staging', '_headers');
    expect(h).not.toContain('script.google');
    expect(h).toContain('noindex');
  });
  it('fails when the site no longer has the expected sign-up URL', () => {
    expect(() => useOwnApi({ html: '', appJs: '' })).toThrow(/not found/);
  });
});

describe('guards', () => {
  it('rejects inline handlers but ignores script text', () => {
    expect(() => assertNoInlineHandlers('<button onclick="x()">', 'a')).toThrow(/inline/);
    expect(() => assertNoInlineHandlers('<script>let onclick = 1</script><p data-on="1">', 'a')).not.toThrow();
  });
  it('rejects unknown targets', async () => {
    await expect(build('prod')).rejects.toThrow(/Unknown target/);
  });
});
