import type { Loader } from 'astro/loaders';
import { Client, isFullPage, isFullBlock, iteratePaginatedAPI } from '@notionhq/client';
import type { PageObjectResponse, QueryDataSourceParameters } from '@notionhq/client';
import { unified } from 'unified';
import notionRehype from 'notion-rehype-k';
import rehypeSlug from 'rehype-slug';
import rehypeKatex from 'rehype-katex';
import rehypeStringify from 'rehype-stringify';
import { fileToUrl } from './notion-schema';

type ClientOptions = NonNullable<ConstructorParameters<typeof Client>[0]>;
type NotionFetch = NonNullable<ClientOptions['fetch']>;

/** Share one request schedule across Books and Posts, below Notion's 3 req/s. */
export function createNotionFetch(intervalMs = 350): NotionFetch {
  let nextStart = 0;
  return async (url, init) => {
    const now = Date.now();
    const start = Math.max(now, nextStart);
    nextStart = start + intervalMs;
    if (start > now) await new Promise((resolve) => setTimeout(resolve, start - now));
    return fetch(url, { ...init, signal: AbortSignal.timeout(30_000) });
  };
}

/** Matching digests can preserve cached entries; validate the stored result. */
export function checkedLoader(loader: Loader): Loader {
  return {
    ...loader,
    async load(context) {
      await loader.load(context);
      for (const entry of context.store.values()) {
        if (!entry.rendered || typeof entry.rendered.html !== 'string') {
          context.store.delete(entry.id);
          throw new Error(`Notion failed to render page ${entry.id}. Retry the build; incomplete pages were not published.`);
        }
        // Defense in depth against stale cached or misconfigured private entries.
        const properties = entry.data.properties as { Published?: boolean } | undefined;
        if (properties?.Published !== true) context.store.delete(entry.id);
      }
    },
  };
}

interface NotionLoaderOptions extends Pick<ClientOptions, 'auth' | 'fetch' | 'retry' | 'timeoutMs'> {
  database_id: string;
  sorts?: QueryDataSourceParameters['sorts'];
}

/** Keep the existing template data contract independent of the Notion SDK version. */
function normalizeProperties(properties: PageObjectResponse['properties']): Record<string, unknown> {
  return Object.fromEntries(Object.entries(properties).map(([name, property]) => {
    let value: unknown;
    switch (property.type) {
      case 'title': value = property.title.map(part => part.plain_text).join(''); break;
      case 'rich_text': value = property.rich_text.map(part => part.plain_text).join(''); break;
      case 'number': value = property.number; break;
      case 'checkbox': value = property.checkbox; break;
      case 'select': value = property.select?.name ?? null; break;
      case 'status': value = property.status?.name ?? null; break;
      case 'multi_select': value = property.multi_select.map(option => option.name); break;
      case 'date': value = property.date; break;
      default: value = undefined;
    }
    return [name, value];
  }));
}

// Older Notion handlers omit empty HAST properties; modern rehype plugins
// correctly expect every element to have the mandatory properties object.
type RenderNode = { type: string; tagName?: string; properties?: Record<string, unknown>; children?: RenderNode[] };
function normalizeElements() {
  return function visit(node: RenderNode): void {
    if (node.type === 'element') node.properties ??= {};
    node.children?.forEach(visit);
  };
}

// Heading fragments live in a content-only namespace, never the app's IDs.
const CONTENT_HEADING_PREFIX = 'content-';

function rewriteHeadingLinks() {
  return (tree: RenderNode) => {
    const ids = new Map<string, string>();
    const walk = (node: RenderNode, visit: (node: RenderNode) => void) => {
      visit(node);
      node.children?.forEach(child => walk(child, visit));
    };
    walk(tree, node => {
      const id = node.properties?.id;
      if (/^h[1-6]$/.test(node.tagName ?? '') && typeof id === 'string' && id.startsWith(CONTENT_HEADING_PREFIX)) ids.set(id.slice(CONTENT_HEADING_PREFIX.length), id);
    });
    walk(tree, node => {
      const href = node.properties?.href;
      if (node.tagName === 'a' && typeof href === 'string' && href.startsWith('#')) {
        let fragment = href.slice(1);
        try { fragment = decodeURIComponent(fragment); } catch {}
        const id = ids.get(fragment);
        if (id) node.properties!.href = '#' + id;
      }
    });
  };
}

async function readBlocks(client: Client, id: string): Promise<unknown[]> {
  const blocks: unknown[] = [];
  for await (const block of iteratePaginatedAPI(client.blocks.children.list, { block_id: id, page_size: 100 })) {
    if (!isFullBlock(block)) throw new Error(`Notion returned an incomplete block in page ${id}`);
    if (block.type === 'image') {
      // The established renderer expects a URL string, not the SDK's file object.
      // Do not fetch images here; static rendering registers the optimized files.
      const url = fileToUrl(block.image);
      if (!url) throw new Error(`Notion image ${block.id} has no supported file source`);
      blocks.push({ ...block, image: { type: block.image.type, [block.image.type]: url, caption: block.image.caption } });
    } else if (block.has_children) {
      const children = await readBlocks(client, block.id);
      const payload = block[block.type as keyof typeof block];
      blocks.push({ ...block, [block.type]: { ...(payload as object), children } });
    } else {
      blocks.push(block);
    }
  }
  return blocks;
}

/** Read-only adapter for the current Notion data-source API and Astro content layer. */
export function createNotionLoader({ database_id, sorts, ...options }: NotionLoaderOptions): Loader {
  return checkedLoader({
    name: 'portfolio-notion',
    async load({ store, logger, parseData, generateDigest }) {
      const client = new Client({ timeoutMs: 60_000, ...options });
      const database = await client.databases.retrieve({ database_id });
      if (!('data_sources' in database) || database.data_sources.length !== 1) {
        throw new Error('The portfolio database must contain exactly one Notion data source.');
      }
      const processor = unified().use(notionRehype, {}).use(normalizeElements).use(rehypeSlug, { prefix: CONTENT_HEADING_PREFIX }).use(rewriteHeadingLinks).use(rehypeKatex, { output: 'mathml' }).use(rehypeStringify);
      const pages: PageObjectResponse[] = [];
      logger.info('Loading published Notion pages');
      for await (const page of iteratePaginatedAPI(client.dataSources.query, {
        data_source_id: database.data_sources[0].id,
        page_size: 100,
        sorts,
        filter: { property: 'Published', checkbox: { equals: true } },
      })) {
        if (!isFullPage(page)) throw new Error('Notion returned an incomplete page.');
        const published = page.properties.Published;
        if (page.archived || page.in_trash || published?.type !== 'checkbox' || !published.checkbox) continue;
        pages.push(page);
      }
      const entries = await Promise.all(pages.map(async (page) => {
        const data = await parseData({ id: page.id, data: { cover: page.cover, properties: normalizeProperties(page.properties) } });
        const blocks = await readBlocks(client, page.id);
        // notion-rehype-k uses VFile.data as its block-array input.
        const file = await processor.process({ data: blocks as unknown as Record<string, unknown> });
        const html = String(file);
        if (blocks.length > 0 && !html.trim()) throw new Error('Notion failed to render a nonempty page; the previous snapshot was preserved.');
        return { id: page.id, digest: generateDigest({ data, html }), data, rendered: { html } };
      }));
      // Commit only a complete snapshot; an API/render failure must not erase the
      // last complete cache or make an unpublished/deleted page linger on success.
      const ids = new Set(entries.map(entry => entry.id));
      for (const id of store.keys()) if (!ids.has(id)) store.delete(id);
      for (const entry of entries) store.set(entry);
    },
  });
}
