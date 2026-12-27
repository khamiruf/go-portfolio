import { expect, it, vi } from 'vitest';
import type { LoaderContext } from 'astro/loaders';
import { createNotionLoader } from '../../src/lib/notion-loader';
import { bookSchema, postSchema, fileToUrl } from '../../src/lib/notion-schema';

const rich = (text: string) => ({ plain_text: text });
function page(id = 'page-1', published = true) {
  return {
    object: 'page', id, archived: false, in_trash: false, last_edited_time: '2026-12-01T00:00:00.000Z',
    cover: null, url: 'https://www.notion.so/' + id,
    properties: {
      Name: { type: 'title', title: [rich('A '), rich('book')] },
      Author: { type: 'rich_text', rich_text: [rich('An author')] },
      Translator: { type: 'rich_text', rich_text: [] },
      ISBN: { type: 'rich_text', rich_text: [rich('9780099448431')] },
      Status: { type: 'select', select: { name: 'read' } },
      Progress: { type: 'number', number: 110 },
      Rating: { type: 'number', number: 4.5 },
      'Date Read': { type: 'date', date: { start: '2026-12-01', end: null, time_zone: null } },
      Tags: { type: 'multi_select', multi_select: [{ name: 'history, politics' }] },
      Published: { type: 'checkbox', checkbox: published },
    },
  };
}
function context(schema = bookSchema) {
  const entries = new Map<string, any>();
  const store = {
    values: () => [...entries.values()], keys: () => [...entries.keys()],
    get: (id: string) => entries.get(id), delete: (id: string) => entries.delete(id),
    set: (entry: any) => { if (entries.get(entry.id)?.digest === entry.digest) return false; entries.set(entry.id, entry); return true; },
  };
  return { entries, context: {
    store, logger: { info: vi.fn() }, generateDigest: (data: unknown) => JSON.stringify(data),
    parseData: async ({ data }: { data: unknown }) => schema.parse(data),
  } as unknown as LoaderContext };
}
function transport(overrides: Record<string, unknown> = {}) {
  return vi.fn(async (url: string, init?: RequestInit) => {
    const path = new URL(url).pathname;
    expect(init?.method ?? 'GET').toMatch(/^(GET|POST)$/);
    const replies: Record<string, unknown> = {
      '/v1/databases/books-db': { object: 'database', id: 'books-db', data_sources: [{ id: 'books-source' }] },
      '/v1/data_sources/books-source/query': { results: [page()], has_more: false, next_cursor: null },
      '/v1/blocks/page-1/children': { results: [
        { object: 'block', id: 'paragraph-1', type: 'paragraph', has_children: false, paragraph: { rich_text: [{ type: 'text', plain_text: 'A note.', text: { content: 'A note.', link: null }, annotations: { italic: true } }] } },
      ], has_more: false, next_cursor: null },
      ...overrides,
    };
    if (!(path in replies)) throw new Error('Unexpected Notion read: ' + path);
    return new Response(JSON.stringify(replies[path]), { headers: { 'content-type': 'application/json' } });
  });
}
it('loads current Notion data sources and preserves the app content contract', async () => {
  const fetch = transport();
  const { entries, context: ctx } = context();
  await createNotionLoader({ auth: 'fixture-token', database_id: 'books-db', fetch }).load(ctx);
  const entry = entries.get('page-1');
  expect(entry.data.properties).toMatchObject({ Name: 'A book', Author: 'An author', Progress: 100, Rating: 4.5, Tags: ['history, politics'], Published: true });
  expect(entry.rendered.html).toContain('A note.');
  expect(entry.id).toBe('page-1');
  const query = fetch.mock.calls.find(([url]) => url.includes('/query'))!;
  expect(JSON.parse(query[1]!.body as string).filter).toEqual({ property: 'Published', checkbox: { equals: true } });
  expect(fetch.mock.calls.every(([url]) => new URL(url).hostname === 'api.notion.com')).toBe(true);
});
it('removes private, deleted and archived pages without rendering their bodies', async () => {
  const fetch = transport({ '/v1/data_sources/books-source/query': { results: [page('private', false), { ...page('archived'), archived: true, in_trash: false }], has_more: false, next_cursor: null } });
  const { entries, context: ctx } = context();
  entries.set('previously-published', { id: 'previously-published', data: { properties: { Published: true } }, rendered: { html: 'Old note' } });
  await createNotionLoader({ auth: 'fixture-token', database_id: 'books-db', fetch }).load(ctx);
  expect(entries.size).toBe(0);
  expect(fetch.mock.calls.some(([url]) => url.includes('/blocks/'))).toBe(false);
});
it('preserves the last complete store if a block fetch fails', async () => {
  const fetch = transport();
  const wrapped = async (url: string, init?: RequestInit) => {
    if (url.includes('/blocks/')) throw new Error('Fixture read failure');
    return fetch(url, init);
  };
  const { entries, context: ctx } = context();
  const old = { id: 'old', data: { properties: { Published: true } }, rendered: { html: 'Complete old note' } };
  entries.set('old', old);
  await expect(createNotionLoader({ auth: 'fixture-token', database_id: 'books-db', fetch: wrapped, retry: false }).load(ctx)).rejects.toThrow();
  expect([...entries.values()]).toEqual([old]);
});
it('fails rather than choosing the wrong source in a multi-source database', async () => {
  const fetch = transport({ '/v1/databases/books-db': { object: 'database', id: 'books-db', data_sources: [{ id: 'first' }, { id: 'second' }] } });
  await expect(createNotionLoader({ auth: 'fixture-token', database_id: 'books-db', fetch }).load(context().context)).rejects.toThrow(/exactly one/i);
});
it('requires publication metadata and preserves optional null page counts', () => {
  expect(() => bookSchema.parse({ cover: null, properties: { Name: 'Private' } })).toThrow();
  expect(fileToUrl({ type: 'external', external: { url: 'https://example.com/cover.jpg' } })).toBe('https://example.com/cover.jpg');
  expect(fileToUrl(null)).toBeUndefined();
  expect(() => postSchema.parse({ cover: null, properties: { Name: 'Post', Date: null, Section: 'travel', Tags: [], Published: true } })).not.toThrow();
});

it('paginates pages and nested blocks without downloading media in the loader', async () => {
  const base = transport();
  const paragraph = (id: string, text: string) => ({ object: 'block', id, type: 'paragraph', has_children: false, paragraph: { rich_text: [{ type: 'text', plain_text: text, text: { content: text, link: null }, annotations: {} }] } });
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const path = new URL(url).pathname;
    if (path.endsWith('/query')) {
      const cursor = JSON.parse(init!.body as string).start_cursor;
      return new Response(JSON.stringify(cursor
        ? { results: [page('page-2')], has_more: false, next_cursor: null }
        : { results: [page()], has_more: true, next_cursor: 'page-cursor' }));
    }
    if (path === '/v1/blocks/page-2/children') {
      return new Response(JSON.stringify({ results: [{ object: 'block', id: 'nested', type: 'bulleted_list_item', has_children: true, bulleted_list_item: { rich_text: [] } }], has_more: false, next_cursor: null }));
    }
    if (path === '/v1/blocks/nested/children') {
      const cursor = new URL(url).searchParams.get('start_cursor');
      return new Response(JSON.stringify(cursor
        ? { results: [{ object: 'block', id: 'photo', type: 'image', has_children: false, image: { type: 'external', external: { url: 'https://example.com/photo.jpg' }, caption: [] } }], has_more: false, next_cursor: null }
        : { results: [paragraph('nested-note', 'Nested note')], has_more: true, next_cursor: 'block-cursor' }));
    }
    return base(url, init);
  });
  const { entries, context: ctx } = context();
  await createNotionLoader({ auth: 'fixture-token', database_id: 'books-db', fetch }).load(ctx);
  expect(entries.size).toBe(2);
  expect(entries.get('page-2').rendered.html).toContain('Nested note');
  expect(entries.get('page-2').rendered.html).toContain('src="https://example.com/photo.jpg"');
  expect(fetch.mock.calls.every(([url]) => new URL(url).hostname === 'api.notion.com')).toBe(true);
});

it('revalidates published metadata rather than trusting cached page digests', async () => {
  const malformed = page();
  malformed.properties.Name = { type: 'number', number: 3 } as any;
  const fetch = transport({ '/v1/data_sources/books-source/query': { results: [malformed], has_more: false, next_cursor: null } });
  const { entries, context: ctx } = context();
  const old = { id: 'page-1', digest: malformed.last_edited_time, data: { properties: { Published: true } }, rendered: { html: 'Old complete note' } };
  entries.set(old.id, old);
  await expect(createNotionLoader({ auth: 'fixture-token', database_id: 'books-db', fetch }).load(ctx)).rejects.toThrow();
  expect(entries.get(old.id)).toEqual(old);
});

it('updates refreshed image URLs even when Notion last_edited_time is unchanged', async () => {
  const { entries, context: ctx } = context();
  for (const name of ['old', 'fresh']) {
    const fetch = transport({ '/v1/blocks/page-1/children': { results: [{
      object: 'block', id: 'image-1', type: 'image', has_children: false,
      image: { type: 'external', external: { url: `https://example.com/${name}.jpg` }, caption: [] },
    }], has_more: false, next_cursor: null } });
    await createNotionLoader({ auth: 'fixture-token', database_id: 'books-db', fetch }).load(ctx);
  }
  expect(entries.get('page-1').rendered.html).toContain('fresh.jpg');
  expect(entries.get('page-1').rendered.html).not.toContain('old.jpg');
});

it('namespaces content headings without taking over application IDs', async () => {
  const fetch = transport({ '/v1/blocks/page-1/children': { results: [{
    object: 'block', id: 'heading-1', type: 'heading_2', has_children: false,
    heading_2: { rich_text: [{ type: 'text', plain_text: 'Back to top', text: { content: 'Back to top', link: null }, annotations: {} }] },
  }], has_more: false, next_cursor: null } });
  const { entries, context: ctx } = context();
  await createNotionLoader({ auth: 'fixture-token', database_id: 'books-db', fetch }).load(ctx);
  expect(entries.get('page-1').rendered.html).toContain('id="content-back-to-top"');
  expect(entries.get('page-1').rendered.html).not.toContain('id="back-to-top"');
});

it('preserves accessible native math through the final sanitizer', async () => {
  const fetch = transport({ '/v1/blocks/page-1/children': { results: [{
    object: 'block', id: 'equation-1', type: 'equation', has_children: false, equation: { expression: 'x^2' },
  }], has_more: false, next_cursor: null } });
  const { entries, context: ctx } = context();
  await createNotionLoader({ auth: 'fixture-token', database_id: 'books-db', fetch }).load(ctx);
  const { prepareHtml } = await import('../../src/lib/content');
  const html = await prepareHtml(entries.get('page-1').rendered.html);
  expect(html).toContain('<math');
  expect(html).toContain('<msup>');
  expect(html).not.toContain('katex-html');
});

it('keeps in-content heading links aligned with namespaced heading IDs', async () => {
  const text = (content: string, url: string | null = null) => ({ type: 'text', plain_text: content, href: url, text: { content, link: url ? { url } : null }, annotations: {} });
  const fetch = transport({ '/v1/blocks/page-1/children': { results: [
    { object: 'block', id: 'heading', type: 'heading_2', has_children: false, heading_2: { rich_text: [text('Back to top')] } },
    { object: 'block', id: 'link', type: 'paragraph', has_children: false, paragraph: { rich_text: [text('Jump', '#back-to-top')] } },
  ], has_more: false, next_cursor: null } });
  const { entries, context: ctx } = context();
  await createNotionLoader({ auth: 'fixture-token', database_id: 'books-db', fetch }).load(ctx);
  expect(entries.get('page-1').rendered.html).toContain('href="#content-back-to-top"');
});

it.each(['incomplete', 'private'])('checks a digest-matched %s cache entry after sync', async corruption => {
  const { entries, context: ctx } = context();
  const loader = createNotionLoader({ auth: 'fixture-token', database_id: 'books-db', fetch: transport() });
  await loader.load(ctx);
  const cached = entries.get('page-1');
  if (corruption === 'incomplete') delete cached.rendered;
  else cached.data.properties.Published = false;
  if (corruption === 'incomplete') await expect(loader.load(ctx)).rejects.toThrow('incomplete pages were not published');
  else await loader.load(ctx);
  expect(entries.has('page-1')).toBe(false);
});

it('clears stale private and incomplete entries on a successful empty snapshot', async () => {
  const { entries, context: ctx } = context();
  entries.set('incomplete', { id: 'incomplete', data: {}, digest: 'stale' });
  entries.set('private', { id: 'private', data: { properties: { Published: false } }, rendered: { html: 'Private' } });
  const fetch = transport({ '/v1/data_sources/books-source/query': { results: [], has_more: false, next_cursor: null } });
  await createNotionLoader({ auth: 'fixture-token', database_id: 'books-db', fetch }).load(ctx);
  expect(entries.size).toBe(0);
});
