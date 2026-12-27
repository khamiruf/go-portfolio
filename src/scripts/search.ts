import { replaceUrl } from './navigation';
export {};
type PagefindResult = {
  url: string;
  excerpt: string;
  meta: { title?: string; section?: string; author?: string; date?: string };
};
type Pagefind = {
  init: () => Promise<void>;
  debouncedSearch: (term: string, options?: object, timeoutMs?: number) => Promise<{
    results: { data: () => Promise<PagefindResult> }[];
  } | null>;
};

const MAX_RESULTS = 20;
const form = document.querySelector<HTMLFormElement>('.search-form')!;
const input = document.getElementById('search-input') as HTMLInputElement;
const status = document.getElementById('search-status')!;
const list = document.getElementById('search-results')!;
const empty = document.getElementById('search-empty')!;
const retry = document.getElementById('search-retry')!;

// Pagefind is generated after the Astro build, not bundled by Vite.
const bundle = '/pagefind/pagefind.js';
let pagefind: Promise<Pagefind> | undefined;
const loadPagefind = (): Promise<Pagefind> => (pagefind ??= import(/* @vite-ignore */ bundle));
let revision = 0;
let queryTimer: ReturnType<typeof setTimeout> | undefined;

/** Preserve text and highlights, never active markup from an index fragment. */
function excerptNodes(html: string): Node[] {
  const parsed = document.createElement('template');
  parsed.innerHTML = html;
  return [...parsed.content.childNodes].map((node) => {
    if (node instanceof HTMLElement && node.tagName === 'MARK') {
      const mark = document.createElement('mark');
      mark.textContent = node.textContent;
      return mark;
    }
    return document.createTextNode(node.textContent ?? '');
  });
}

function renderResult(result: PagefindResult): HTMLLIElement | null {
  const url = new URL(result.url, location.origin);
  if (url.origin !== location.origin || !['http:', 'https:'].includes(url.protocol)) return null;
  const li = document.createElement('li');
  const meta = document.createElement('div');
  meta.className = 'post-meta';
  const link = document.createElement('a');
  link.href = url.pathname + url.search + url.hash;
  link.textContent = result.meta.title || result.url;
  meta.append(link);

  const byline = [result.meta.author, result.meta.date].filter(Boolean).join(' · ');
  if (byline) {
    const text = document.createElement('span');
    text.className = 'search-byline';
    text.textContent = byline;
    meta.append(text);
  }
  const excerpt = document.createElement('p');
  excerpt.className = 'search-excerpt';
  excerpt.append(...excerptNodes(result.excerpt));
  meta.append(excerpt);
  if (result.meta.section) {
    const tags = document.createElement('span');
    tags.className = 'tags';
    const tag = document.createElement('span');
    tag.className = 'tag';
    tag.textContent = result.meta.section;
    tags.append(tag);
    meta.append(tags);
  }
  li.append(meta);
  return li;
}

async function run(rawTerm: string) {
  const term = rawTerm.trim().slice(0, 200);
  const current = ++revision;
  const url = new URL(location.href);
  if (term) url.searchParams.set('q', term);
  else url.searchParams.delete('q');
  clearTimeout(queryTimer);
  if (term) queryTimer = setTimeout(() => replaceUrl(url), 200);
  else replaceUrl(url);
  empty.hidden = retry.hidden = true;
  list.setAttribute('aria-busy', String(!!term));
  if (!term) {
    status.textContent = '';
    list.replaceChildren();
    return;
  }
  status.textContent = 'Searching…';
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const search = await Promise.race([
      (async () => {
        const found = await (await loadPagefind()).debouncedSearch(term, {}, 200);
        if (!found) return null;
        const results = await Promise.all(found.results.slice(0, MAX_RESULTS).map((r) => r.data()));
        return { total: found.results.length, results };
      })(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Search timed out')), 10_000);
      }),
    ]);
    if (current !== revision || !search) return;
    const { total, results } = search;
    list.replaceChildren(...results.map(renderResult).filter((li): li is HTMLLIElement => li !== null));
    empty.hidden = total > 0;
    status.textContent = total === 0
      ? `Nothing found for “${term}”.`
      : total > MAX_RESULTS
        ? `Top ${MAX_RESULTS} of ${total} results for “${term}”.`
        : `${total} ${total === 1 ? 'result' : 'results'} for “${term}”.`;
  } catch {
    if (current !== revision) return;
    pagefind = undefined;
    list.replaceChildren();
    status.textContent = 'Search could not load. Try again, or browse by section.';
    retry.hidden = false;
  } finally {
    clearTimeout(timer);
    if (current === revision) list.setAttribute('aria-busy', 'false');
  }
}

input.addEventListener('input', (event) => {
  if (!(event as InputEvent).isComposing) void run(input.value);
});
input.addEventListener('compositionend', () => void run(input.value));
form.addEventListener('submit', (event) => {
  event.preventDefault();
  void run(input.value);
});
retry.addEventListener('click', () => {
  input.focus();
  void run(input.value);
});
window.addEventListener('popstate', restoreQuery);
function restoreQuery() {
  input.value = new URLSearchParams(location.search).get('q')?.slice(0, 200) ?? '';
  void run(input.value);
}
restoreQuery();
