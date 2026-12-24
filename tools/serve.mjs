#!/usr/bin/env node
// Serves dist/ on 127.0.0.1 with the headers of public/_headers, like the real host does.
//   node tools/serve.mjs [port]
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { gzipSync } from 'node:zlib';

const root = join(import.meta.dirname, '..', 'dist'), port = Number(process.argv[2] ?? 8472);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.bin': 'application/octet-stream' };
const rules = [];
for (const line of readFileSync(join(root, '_headers'), 'utf8').split('\n')) {
  if (/^\S/.test(line)) rules.push({ test: new RegExp(`^${line.trim().replaceAll('*', '.*')}$`), headers: {} });
  else if (line.trim()) { const k = line.indexOf(':'); rules.at(-1).headers[line.slice(0, k).trim()] = line.slice(k + 1).trim(); }
}

createServer(async (req, res) => {
  let path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (path.endsWith('/')) path += 'index.html';
  for (const r of rules) if (r.test.test(path)) for (const [k, v] of Object.entries(r.headers)) res.setHeader(k, v);
  try {
    let body = await readFile(join(root, path)); const type = TYPES[extname(path)] ?? 'application/octet-stream';
    res.setHeader('Content-Type', type);
    if (/text|json|svg|octet/.test(type) && /gzip/.test(req.headers['accept-encoding'] ?? '')) { body = gzipSync(body); res.setHeader('Content-Encoding', 'gzip'); }
    res.setHeader('Content-Length', body.length);
    res.end(body);
  } catch { res.statusCode = 404; res.setHeader('Content-Type', TYPES['.html']); res.end(await readFile(join(root, '404.html'))); }
}).listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}/`));
