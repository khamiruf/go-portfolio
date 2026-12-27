import { describe, expect, it } from 'vitest';
import { dateStart, isoDate, longDate, prepareHtml, readingStats, excerpt, buildSlugMap } from '../../src/lib/content';

describe('content boundaries', () => {
  it('treats invalid dates as absent', () => {
    expect(dateStart({ start: 'not-a-date', end: null, time_zone: null })).toBeNull();
    expect(isoDate(new Date(NaN))).toBe('');
    expect(longDate(new Date(NaN))).toBe('');
  });
  it('does not count empty markup or escaped spaces as words', () => {
    expect(readingStats('<p>&nbsp;</p>')).toEqual({ words: 0, minutes: 1 });
    expect(excerpt('<script>secret()</script><p>Hello &amp; goodbye</p>')).toBe('Hello & goodbye');
  });
  it('sanitizes executable markup without losing prose', async () => {
    const html = await prepareHtml('<p id="hello">Hello <strong>world</strong></p><script>alert(1)</script><img src="/assets/missing.jpg" onerror="alert(1)"><a href="javascript:alert(1)">bad link</a>');
    expect(html).toContain('<strong>world</strong>');
    expect(html).not.toMatch(/script|onerror|javascript:/);
  });
  it('does not rewrite foreign asset links or text', async () => {
    const html = await prepareHtml('<p>https://other.example/assets/page</p><img src="https://other.example/assets/photo.jpg"><img src="https://khamiruf.com/assets/media/books/unease.jpg">');
    expect(html).toContain('https://other.example/assets/photo.jpg');
    expect(html).toContain('https://other.example/assets/page');
    expect(html).toContain('src="/assets/media/books/unease.jpg"');
  });
  it('keeps all slugs unique even when suffixes collide with titles', () => {
    const entries = [
      { id: 'aaaaaa-1', title: 'Hello', scope: 'travel' },
      { id: 'bbbbbb-1', title: 'Hello', scope: 'travel' },
      { id: 'cccccc-1', title: 'Hello-bbbbbb', scope: 'travel' },
      { id: 'aaaaaa-2', title: '日本', scope: 'travel' },
      { id: 'aaaaaa-3', title: '日本', scope: 'travel' },
      { id: 'dddddd-1', title: 'Hello', scope: 'projects' },
    ];
    const map = buildSlugMap(entries);
    const travel = entries.filter(e => e.scope === 'travel').map(e => map.get(e.id));
    expect(new Set(travel).size).toBe(travel.length);
    expect(map.get('dddddd-1')).toBe('hello');
    expect([...buildSlugMap([...entries].reverse())]).toEqual([...map]);
  });
});

it('registers runtime image requests with the static image pipeline', async () => {
  let source = '';
  const html = await prepareHtml('<img src="/_image?href=https%3A%2F%2Fexample.com%2Fphoto.jpg&amp;w=200">', async src => {
    source = src;
    return { src: '/_astro/photo.webp', width: 200, height: 300 };
  });
  expect(source).toContain('&w=200');
  expect(html).toContain('src="/_astro/photo.webp"');
  expect(html).toContain('width="200" height="300"');
});

it('normalizes only structurally valid ISBNs and clamps CMS numbers', async () => {
  const { normalizeIsbn, clampNumber } = await import('../../src/lib/content');
  expect(normalizeIsbn('978-0-09-944843-1')).toBe('9780099448431');
  expect(normalizeIsbn('0-8044-2957-x')).toBe('080442957X');
  expect(normalizeIsbn('https://example.com/9780099448431')).toBeNull();
  expect(normalizeIsbn('123')).toBeNull();
  expect(clampNumber(-10, 100)).toBe(0);
  expect(clampNumber(110, 100)).toBe(100);
  expect(clampNumber(NaN, 100)).toBeNull();
});

it('protects mixed-case blank targets from explicit opener access', async () => {
  const html = await prepareHtml('<a href="https://example.com" target="_BLANK" rel="opener">Link</a>');
  expect(html).toContain('rel="noopener noreferrer"');
});

it('preserves dollar replacement sequences in optimized image URLs', async () => {
  const html = await prepareHtml('<img src="https://example.com/a.jpg?q=$&amp;x=1">', async src => ({ src }));
  expect(html).toContain('src="https://example.com/a.jpg?q=$&amp;x=1"');
  expect(html.match(/\ssrc=/g)).toHaveLength(1);
});

it.each(['//example.com/pixel', 'javascript:alert(1)', 'http://example.com/pixel'])(
  'rejects unsafe image sources returned after sanitization: %s', async src => {
    await expect(prepareHtml('<img src="/safe.webp">', async () => ({ src }))).rejects.toThrow();
  },
);
