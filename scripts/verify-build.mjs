// Final static-output gate. Never ship missing local assets, expiring image URLs,
// inline event handlers, or a build token. Generate an inline-script-hashed CSP.
import { readdir, readFile, writeFile, stat } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { createHash } from 'node:crypto';
import { hasTemporaryImageCredentials, isSafeImageSource } from '../src/lib/image-policy.mjs';

const root = resolve('dist');
const failures = [];
const scripts = new Set();
let pages = 0;
let imageCount = 0;
async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = resolve(dir, entry.name);
    if (entry.isDirectory()) yield* walk(path);
    else yield path;
  }
}
for await (const file of walk(root)) {
  if (!/\.(html|js|json|xml|css)$/.test(file)) continue;
  const text = await readFile(file, 'utf8');
  // Report file names only, not secret values or source URLs.
  const token = process.env.NOTION_TOKEN;
  if ((token && text.includes(token)) || /\b(?:ntn_|secret_)[A-Za-z0-9]{24,}\b/.test(text)) {
    failures.push(`Possible credential in ${file.slice(root.length)}`);
  }
  if (!file.endsWith('.html')) continue;
  pages++;
  if (/<[a-z][^>]*\son[a-z]+\s*=/i.test(text)) failures.push(`Inline event handler in ${file.slice(root.length)}`);
  for (const [, attrs, body] of text.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (!/\bsrc\s*=/.test(attrs) && body.trim()) scripts.add(`'sha256-${createHash('sha256').update(body).digest('base64')}'`);
  }
  for (const [, src] of text.matchAll(/<img\b[^>]*\ssrc="([^"]+)"/gi)) {
    imageCount++;
    const decodedSource = src.replace(/&amp;/g, '&');
    if (!isSafeImageSource(decodedSource)) failures.push(`Unsafe image source in ${file.slice(root.length)}`);
    if (hasTemporaryImageCredentials(decodedSource)) {
      failures.push(`Expiring image URL in ${file.slice(root.length)}`);
    }
    if (!src.startsWith('/') || src.startsWith('//')) continue;
    let path;
    try { path = resolve(root, '.' + decodeURIComponent(src.split(/[?#]/)[0])); }
    catch { failures.push(`Invalid image URL in ${file.slice(root.length)}`); continue; }
    if (!path.startsWith(root + sep) || !(await stat(path).catch(() => null))?.isFile()) {
      failures.push(`Missing local image in ${file.slice(root.length)}: ${src.split('?')[0]}`);
    }
  }
}
if (!pages) failures.push('No HTML pages were generated');
if (failures.length) throw new Error(`Build output validation failed:\n${[...new Set(failures)].join('\n')}`);

const policy = [
  "default-src 'self'",
  `script-src 'self' 'wasm-unsafe-eval' ${[...scripts].sort().join(' ')}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' https: data:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  'upgrade-insecure-requests',
].join('; ');
const headers = (await readFile('public/_headers', 'utf8')).replace(/\r\n/g, '\n');
if (!/^\/\*$/m.test(headers)) throw new Error('Missing global /* rule for generated Content-Security-Policy');
await writeFile(resolve(root, '_headers'), headers.replace(/^\/\*$/m, `/*\n  Content-Security-Policy: ${policy}\n`));
console.log(`Verified ${pages} pages and ${imageCount} image references; generated CSP with ${scripts.size} inline script hashes.`);
