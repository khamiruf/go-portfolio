import { afterEach, expect, it, vi } from 'vitest';
import type { Loader, LoaderContext } from 'astro/loaders';
import { checkedLoader, createNotionFetch } from '../../src/lib/notion-loader';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
it('spaces simultaneous requests across a shared CMS client schedule', async () => {
  vi.useFakeTimers();
  const calls: number[] = [];
  vi.stubGlobal('fetch', vi.fn(async () => { calls.push(Date.now()); return new Response('{}'); }));
  const fetch = createNotionFetch(350);
  const pending = Promise.all([fetch('https://api.notion.com/a'), fetch('https://api.notion.com/b'), fetch('https://api.notion.com/c')]);
  await vi.advanceTimersByTimeAsync(700);
  await pending;
  expect(calls.map(t => t - calls[0])).toEqual([0, 350, 700]);
});
it('rejects an incomplete render instead of publishing an empty page', async () => {
  const remove = vi.fn();
  const context = { store: { values: () => [{ id: 'failed-page', data: {} }], delete: remove } } as unknown as LoaderContext;
  const loader = checkedLoader({ name: 'fixture', load: vi.fn() } satisfies Loader);
  await expect(loader.load(context)).rejects.toThrow('incomplete pages were not published');
  expect(remove).toHaveBeenCalledWith('failed-page');
});
it('removes unpublished entries after sync', async () => {
  const remove = vi.fn();
  const context = { store: { values: () => [{ id: 'private', data: { properties: { Published: false } }, rendered: { html: 'private note' } }], delete: remove } } as unknown as LoaderContext;
  await checkedLoader({ name: 'fixture', load: vi.fn() }).load(context);
  expect(remove).toHaveBeenCalledWith('private');
});
