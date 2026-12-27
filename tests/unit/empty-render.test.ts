import { expect, it, vi } from 'vitest';
import type { LoaderContext } from 'astro/loaders';
vi.mock('notion-rehype-k', () => ({ default: function (this: any) {
  this.Parser = () => ({ type: 'root', children: [] });
} }));
import { createNotionLoader } from '../../src/lib/notion-loader';

it('preserves the complete cache if a nonempty block list renders to nothing', async () => {
  const old = { id: 'old', data: { properties: { Published: true } }, rendered: { html: 'A complete note' } };
  const entries = new Map<string, any>([['old', old]]);
  const ctx = {
    store: { keys: () => entries.keys(), values: () => entries.values(), set: (entry: any) => entries.set(entry.id, entry), delete: (id: string) => entries.delete(id) },
    logger: { info: vi.fn() }, generateDigest: JSON.stringify,
    parseData: async ({ data }: { data: unknown }) => data,
  } as unknown as LoaderContext;
  const fetch = vi.fn(async (url: string) => {
    const data = url.includes('/databases/') ? { data_sources: [{ id: 'source' }] }
      : url.includes('/query') ? { results: [{ object: 'page', id: 'page', url: 'https://www.notion.so/fixture', properties: { Published: { type: 'checkbox', checkbox: true } } }], has_more: false }
      : { results: [{ object: 'block', id: 'note', type: 'paragraph', has_children: false, paragraph: { rich_text: [] } }], has_more: false };
    return new Response(JSON.stringify(data));
  });
  await expect(createNotionLoader({ database_id: 'fixture', auth: 'fixture-only', fetch }).load(ctx)).rejects.toThrow(/render/i);
  expect([...entries.values()]).toEqual([old]);
});
