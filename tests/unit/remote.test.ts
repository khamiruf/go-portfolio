import { afterEach, expect, it, vi } from 'vitest';
import { allowedRemoteUrl, fetchRemote } from '../../src/lib/remote';

afterEach(() => vi.unstubAllGlobals());
it('allows only known HTTPS build input hosts', () => {
  expect(allowedRemoteUrl('https://covers.openlibrary.org/b/isbn/123-L.jpg')).toBe(true);
  for (const url of ['http://covers.openlibrary.org/x', 'https://127.0.0.1/x', 'https://openlibrary.org.evil.example/x', 'https://user:pass@openlibrary.org/x', 'https://openlibrary.org:1234/x', 'file:///etc/passwd', 'https://s3.us-west-2.amazonaws.com/private/x']) {
    expect(allowedRemoteUrl(url), url).toBe(false);
  }
});
it('validates redirect destinations before fetching them', async () => {
  const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 302, headers: { location: 'https://127.0.0.1/private' } }));
  vi.stubGlobal('fetch', fetch);
  await expect(fetchRemote('https://openlibrary.org/', 1000)).rejects.toThrow('not allowed');
  expect(fetch).toHaveBeenCalledTimes(1);
});
it('enforces byte limits even without content length', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('too large')));
  await expect(fetchRemote('https://openlibrary.org/', 1000, 2)).rejects.toThrow('too large');
});

it('allows only the Internet Archive cover namespace, not arbitrary archive downloads', () => {
  expect(allowedRemoteUrl('https://archive.org/download/olcovers59/olcovers59-L.zip/597870-L.jpg')).toBe(true);
  expect(allowedRemoteUrl('https://ia600803.us.archive.org/view_archive.php?archive=/13/items/olcovers59/olcovers59-L.zip&file=597870-L.jpg')).toBe(true);
  expect(allowedRemoteUrl('https://archive.org/download/l_covers_0015/l_covers_0015_17.zip/0015175631-L.jpg')).toBe(true);
  expect(allowedRemoteUrl('https://ia800603.us.archive.org/view_archive.php?archive=/5/items/l_covers_0015/l_covers_0015_17.zip&file=0015175631-L.jpg')).toBe(true);
  for (const url of [
    'https://archive.org/download/other/file.mp3',
    'https://ia800603.us.archive.org/view_archive.php?archive=/5/items/other/other.zip&file=track.mp3',
    'https://ia800603.us.archive.org/private',
    'https://ia800603.us.archive.org.evil.example/view_archive.php',
    'http://archive.org/download/l_covers_0015/l_covers_0015_17.zip/0015175631-L.jpg',
  ]) expect(allowedRemoteUrl(url), url).toBe(false);
});
