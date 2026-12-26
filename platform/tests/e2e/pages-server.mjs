// Serves the repository root like GitHub Pages does. Only for the browser tests.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '../../..');
const TYPE = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp' };
createServer(async (q, s) => {
  const f = path.join(root, path.normalize(new URL(q.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
  try { const b = await readFile(f); s.writeHead(200, { 'Content-Type': TYPE[path.extname(f)] ?? 'application/octet-stream' }).end(b); }
  catch { s.writeHead(404).end(); }
}).listen(8788, '127.0.0.1');
