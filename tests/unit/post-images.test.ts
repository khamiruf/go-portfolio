import { expect, it, vi } from 'vitest';
vi.mock('astro:assets', () => ({ getImage: vi.fn(() => { throw new Error('Unexpected image API call'); }) }));
import { optimizePostImage } from '../../src/lib/post-images';

it.each(['//example.com/pixel', 'http://example.com/pixel', 'javascript:alert(1)', '/\\example.com/pixel'])(
  'rejects unsafe legacy image href values: %s', async source => {
    await expect(optimizePostImage('/_image?href=' + encodeURIComponent(source))).rejects.toThrow('Unsafe article image source');
  },
);
it.each(['sig=abc', 'X-Goog-Signature=abc', 'auth=abc', 'access_token=abc'])(
  'rejects temporary credentials on untrusted external image hosts: %s', async query => {
    await expect(optimizePostImage('https://example.com/photo.jpg?' + query)).rejects.toThrow('expiring image source');
  },
);
it('preserves unsigned external HTTPS images', async () => {
  expect(await optimizePostImage('https://example.com/photo.jpg?width=300')).toEqual({ src: 'https://example.com/photo.jpg?width=300' });
});

it('reads only a bounded HEIC metadata prefix instead of a duplicate full download', async () => {
  const { readFile } = await import('node:fs/promises');
  const { getImage } = await import('astro:assets');
  vi.mocked(getImage).mockResolvedValue({ src: '/_astro/photo.webp', options: { width: 32, height: 24 } } as any);
  const bytes = Buffer.concat([await readFile('tests/fixtures/solid.heic'), Buffer.alloc(1024 * 1024)]);
  let delivered = 0;
  vi.stubGlobal('fetch', vi.fn(async () => new Response(new ReadableStream({
    pull(controller) {
      if (delivered >= bytes.length) return controller.close();
      const chunk = bytes.subarray(delivered, delivered + 64 * 1024);
      delivered += chunk.length;
      controller.enqueue(chunk);
    },
  }))));
  try {
    expect((await optimizePostImage('https://file.notion.so/fixture.heic')).src).toBe('/_astro/photo.webp');
    expect(delivered).toBeLessThanOrEqual(320 * 1024);
  } finally { vi.unstubAllGlobals(); }
});
