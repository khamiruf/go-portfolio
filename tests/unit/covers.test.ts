import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import sharp from 'sharp';

const mocks = vi.hoisted(() => ({ files: new Map<string, Buffer>(), fetch: vi.fn() }));
vi.mock('node:fs/promises', () => ({
  mkdir: vi.fn(async () => {}),
  readFile: vi.fn(async (file: string) => {
    const bytes = mocks.files.get(file);
    if (!bytes) throw new Error('ENOENT');
    return bytes;
  }),
  writeFile: vi.fn(async (file: string, bytes: Buffer) => { mocks.files.set(file, bytes); }),
  rename: vi.fn(async (from: string, to: string) => {
    mocks.files.set(to, mocks.files.get(from)!);
    mocks.files.delete(from);
  }),
}));
vi.mock('../../src/lib/notion', () => ({ isbnOf: (entry: any) => entry.data.properties.ISBN ?? null }));
vi.mock('../../src/lib/remote', async importOriginal => ({
  ...await importOriginal<typeof import('../../src/lib/remote')>(), fetchRemote: mocks.fetch,
}));

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  mocks.files.clear();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const book = (url: string, type = 'external') => ({
  id: url, data: { properties: { Name: 'Fixture' }, cover: { type, [type]: type === 'file' ? { url, expiry_time: '2099-01-01' } : { url } } },
}) as any;
const image = () => sharp({ create: { width: 40, height: 60, channels: 3, background: '#c8b8a8' } }).jpeg().toBuffer();

it('returns local WebP bytes and reuses an intact disk cache', async () => {
  const bytes = await image();
  mocks.fetch.mockImplementation(async () => new Response(new Uint8Array(bytes)));
  const { getCover } = await import('../../src/lib/covers');
  const url = 'https://file.notion.so/fixture.jpg?signature=first';
  const cover = await getCover(book(url, 'file'));
  expect(cover).toMatchObject({ src: expect.stringMatching(/^\/covers\/[a-f0-9]+\.webp$/), width: 40, height: 60, bytes: expect.any(Buffer) });
  expect((await sharp(cover!.bytes).metadata()).format).toBe('webp');
  const cached = await getCover(book(url.replace('first', 'refreshed'), 'file'));
  expect(cached).toEqual(cover);
  expect(mocks.fetch).toHaveBeenCalledTimes(1);
});

it('does not merge distinct query-identified external covers', async () => {
  const bytes = await image();
  mocks.fetch.mockImplementation(async () => new Response(new Uint8Array(bytes)));
  const { getCover } = await import('../../src/lib/covers');
  await getCover(book('https://covers.openlibrary.org/fixture.jpg?edition=one'));
  await getCover(book('https://covers.openlibrary.org/fixture.jpg?edition=two'));
  expect(mocks.fetch).toHaveBeenCalledTimes(2);
});

it('redownloads a corrupt cache entry instead of publishing broken bytes', async () => {
  const bytes = await image();
  mocks.fetch.mockImplementation(async () => new Response(new Uint8Array(bytes)));
  const { getCover } = await import('../../src/lib/covers');
  const url = 'https://file.notion.so/fixture.jpg?signature=first';
  await getCover(book(url, 'file'));
  for (const key of mocks.files.keys()) mocks.files.set(key, Buffer.from('truncated'));
  const cover = await getCover(book(url.replace('first', 'new'), 'file'));
  expect(cover?.src).toMatch(/^\/covers\/.+\.webp$/);
  expect(mocks.fetch).toHaveBeenCalledTimes(2);
});

it('returns null rather than exposing a signed URL when downloading fails', async () => {
  mocks.fetch.mockRejectedValue(new Error('Unavailable'));
  const { getCover } = await import('../../src/lib/covers');
  await expect(getCover(book('https://file.notion.so/private.jpg?signature=secret', 'file'))).resolves.toBeNull();
});

it('does not fetch cover sources outside the allowlist', async () => {
  const { getCover } = await import('../../src/lib/covers');
  await expect(getCover(book('https://untrusted.example/cover.jpg'))).resolves.toBeNull();
  expect(mocks.fetch).not.toHaveBeenCalled();
});
