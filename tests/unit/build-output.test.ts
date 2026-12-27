import { afterEach, expect, it } from 'vitest';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

const script = resolve('scripts/verify-build.mjs');
const dirs: string[] = [];
afterEach(async () => { await Promise.all(dirs.splice(0).map(dir => rm(dir, { recursive: true, force: true }))); });
async function fixture(html: string) {
  const cwd = await mkdtemp(resolve(tmpdir(), 'portfolio-build-'));
  dirs.push(cwd);
  await mkdir(resolve(cwd, 'dist'));
  await mkdir(resolve(cwd, 'public'));
  await writeFile(resolve(cwd, 'dist/index.html'), html);
  await writeFile(resolve(cwd, 'public/_headers'), '/*\n  X-Content-Type-Options: nosniff\n');
  return cwd;
}
it('hashes inline scripts without allowing arbitrary inline scripts', async () => {
  const cwd = await fixture('<h1>Good build</h1><script>console.log("hello")</script>');
  execFileSync(process.execPath, [script], { cwd, stdio: 'pipe' });
  const headers = await readFile(resolve(cwd, 'dist/_headers'), 'utf8');
  expect(headers).toContain("script-src 'self' 'wasm-unsafe-eval' 'sha256-");
  expect(headers).not.toMatch(/script-src[^;]+unsafe-inline/);
});
it.each([
  ['<img src="/missing.webp">', 'Missing local image'],
  ['<img src="https://example.com/photo?X-Amz-Signature=private">', 'Expiring image URL'],
  ['<img src="/photo.webp" onerror="alert(1)">', 'Inline event handler'],
  ['<p>ntn_abcdefghijklmnopqrstuvwxyz123456</p>', 'Possible credential'],
])('rejects unsafe build output: %s', async (html, message) => {
  const cwd = await fixture(html);
  let output = '';
  try { execFileSync(process.execPath, [script], { cwd, stdio: 'pipe' }); }
  catch (error) { output = String((error as { stderr: Buffer }).stderr); }
  expect(output).toContain(message);
});

it.each(['sig=abc', 'X-Goog-Signature=abc', 'auth=abc', 'access_token=abc'])(
  'rejects other known temporary image credentials: %s', async query => {
    const cwd = await fixture(`<img src="https://example.com/photo.jpg?${query}">`);
    expect(() => execFileSync(process.execPath, [script], { cwd, stdio: 'pipe' })).toThrow();
  },
);

it('fails if the global security-header rule is missing', async () => {
  const cwd = await fixture('<h1>Good build</h1>');
  await writeFile(resolve(cwd, 'public/_headers'), '/covers/*\n  Cache-Control: public\n');
  expect(() => execFileSync(process.execPath, [script], { cwd, stdio: 'pipe' })).toThrow();
});
