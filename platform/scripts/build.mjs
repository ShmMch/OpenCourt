// Builds the public site for one environment into dist/<target>.
//
// The website source stays at the repository root, where GitHub Pages and the
// "update the site with AI" workflow already use it. This script only copies it.
//   production           byte-for-byte copy, uses the live Google Sheets sign-up service
//   staging, development same site, but every sign-up call goes to our own /api/games/exec
import { createHash } from 'node:crypto';
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const TARGETS = ['development', 'staging', 'production'];
const PLATFORM = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIRS = ['css', 'js', 'img', 'fonts', 'assets'];
const PUBLIC_FILES = /\.(html|xml|txt|ico|webmanifest)$/;

const LIVE_API = /https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec/g;
const OWN_API = '/api/games/exec'; // our own database, or demo games where there is none
const LIVE_API_GUARD = String.raw`/^https:\/\/script\.google(usercontent)?\.com\//.test(API_URL)`;

function count(text, needle) {
  return text.split(needle).length - 1;
}

/** Point the site at our own API. Fails if the site changed in a way we no longer recognise. */
export function useOwnApi({ html, appJs }) {
  if (!html.match(LIVE_API) || !appJs.match(LIVE_API)) throw new Error('Live sign-up URL not found in index.html or js/app.js');
  if (count(appJs, LIVE_API_GUARD) !== 1) throw new Error('Sign-up URL check not found in js/app.js; update LIVE_API_GUARD in scripts/build.mjs');
  return {
    html: html.replace(LIVE_API, OWN_API).replace(/<link rel="preconnect" href="https:\/\/script\.google[^>]*>\n?/g, ''),
    appJs: appJs.replace(LIVE_API, OWN_API).replace(LIVE_API_GUARD, 'true')
  };
}

export function inlineScriptHashes(html) {
  return [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)]
    .map(m => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`);
}

/** Inline handlers would be blocked by the security policy, so stop the build instead of shipping a dead button. */
export function assertNoInlineHandlers(html, name) {
  const markup = html.replace(/<script[\s\S]*?<\/script>/gi, '');
  const bad = markup.match(/<[^>]*\s(on[a-z]+\s*=|href\s*=\s*["']?javascript:)[^>]*>/i);
  if (bad) throw new Error(`${name}: inline event handler is not allowed, use addEventListener: ${bad[0].slice(0, 120)}`);
}

export function headersFile(target, hashes) {
  const live = target === 'production';
  const csp = [
    "default-src 'self'",
    `script-src 'self' ${[...new Set(hashes)].join(' ')}`.trim(),
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data:",
    // Outside production the browser itself refuses to contact the live sign-up service.
    `connect-src 'self'${live ? ' https://script.google.com https://script.googleusercontent.com' : ''}`,
    "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'"
  ].join('; ');
  return ['/*',
    `  Content-Security-Policy: ${csp}`,
    '  Strict-Transport-Security: max-age=31536000',
    '  X-Content-Type-Options: nosniff',
    '  X-Frame-Options: DENY',
    '  Referrer-Policy: strict-origin-when-cross-origin',
    '  Permissions-Policy: camera=(), microphone=(), geolocation=()',
    ...(live ? [] : ['  X-Robots-Tag: noindex']), ''].join('\n');
}

export async function build(target, { root = path.resolve(PLATFORM, '..'), out = path.join(PLATFORM, 'dist', target) } = {}) {
  if (!TARGETS.includes(target)) throw new Error(`Unknown target "${target}". Use one of: ${TARGETS.join(', ')}`);
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  for (const e of await readdir(root, { withFileTypes: true })) {
    const wanted = e.isDirectory() ? PUBLIC_DIRS.includes(e.name) : e.isFile() && PUBLIC_FILES.test(e.name);
    if (wanted) await cp(path.join(root, e.name), path.join(out, e.name), { recursive: true });
  }
  await cp(path.join(PLATFORM, 'static'), out, { recursive: true, force: false });

  if (target !== 'production') {
    const htmlPath = path.join(out, 'index.html'), jsPath = path.join(out, 'js/app.js');
    const own = useOwnApi({ html: await readFile(htmlPath, 'utf8'), appJs: await readFile(jsPath, 'utf8') });
    await writeFile(htmlPath, own.html);
    await writeFile(jsPath, own.appJs);
  }

  const hashes = [];
  for (const rel of await readdir(out, { recursive: true })) {
    if (!/\.(html|js)$/.test(rel)) continue;
    const text = await readFile(path.join(out, rel), 'utf8');
    if (target !== 'production' && text.match(LIVE_API)) throw new Error(`${rel} still points at the live sign-up service`);
    if (rel.endsWith('.html')) { assertNoInlineHandlers(text, rel); hashes.push(...inlineScriptHashes(text)); }
  }
  await writeFile(path.join(out, '_headers'), headersFile(target, hashes));
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  build(process.argv[2]).then(
    out => console.log(`Built ${process.argv[2]} -> ${path.relative(process.cwd(), out)}`),
    err => { console.error(err.message); process.exit(1); });
}
