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

describe.each(['staging', 'production'])('%s build', target => {
  it('changes only the sign-up address in the site', async () => {
    for (const f of ['css/style.css', 'js/content.js', 'js/football.js', 'img/logo.webp', 'img/qr.png'])
      expect(await readFile(path.join(out[target], f)), f).toEqual(await readFile(path.join(root, f)));
    expect(await read(target, 'js/app.js')).toContain("const API_URL = '/api/games/exec'");
  });
  it('publishes nothing but the site', async () => {
    expect((await readdir(out[target])).sort()).toEqual(['404.html', '_headers', 'account.html', 'admin.html', 'app', 'css', 'img', 'index.html', 'js', 'tracks.html']);
  });
  it('cannot reach the Google sign-up service', async () => {
    for (const f of ['index.html', 'js/app.js']) expect(await read(target, f), f).not.toContain('script.google.com/macros');
    const h = await read(target, '_headers');
    expect(h).not.toContain('script.google');
    expect(h.includes('noindex')).toBe(target === 'staging');
    for (const hash of inlineScriptHashes(await read(target, 'index.html'))) expect(h).toContain(hash);
  });
});
it('the build fails when the site no longer has the expected sign-up URL', () => {
  expect(() => useOwnApi({ html: '', appJs: '' })).toThrow(/not found/);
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

it('every script of the pages can be read by the browser', async () => {
  const { execFileSync } = await import('node:child_process');
  for (const [dir, module] of [['js', false], ['app', true]]) for (const f of (await readdir(path.join(out.production, dir))).filter(f => f.endsWith('.js')))
    execFileSync(process.execPath, module ? ['--check', '--input-type=module'] : ['--check', path.join(out.production, dir, f)], module ? { input: await readFile(path.join(out.production, dir, f)), stdio: ['pipe', 'ignore', 'pipe'] } : {});
});
