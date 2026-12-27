import { getCollection, type CollectionEntry } from 'astro:content';
import { normalizeIsbn, buildSlugMap, slugify, dateStart, readingStats, excerpt } from './content';
export { slugify, dateStart, isoDate, longDate, excerpt, prepareHtml, readingStats } from './content';

export type BookEntry = CollectionEntry<'books'>;
export type PostEntry = CollectionEntry<'posts'>;

export const SECTIONS = ['readings', 'projects', 'learnings', 'travel'] as const;
export const POST_SECTIONS = ['projects', 'learnings', 'travel'] as const;
export type PostSection = (typeof POST_SECTIONS)[number];

const slugMaps = new Map<string, Promise<Map<string, string>>>();

/**
 * Assign every entry in a collection a unique URL slug. Titles that slugify to
 * nothing (e.g. all-Japanese) fall back to the Notion page id, and titles that
 * collide within the same URL space get a short id suffix instead of silently
 * overwriting each other's page.
 */
function slugMap(collection: 'books' | 'posts'): Promise<Map<string, string>> {
  let cached = import.meta.env.DEV ? undefined : slugMaps.get(collection);
  if (!cached) {
    cached = getCollection(collection).then((entries) => {
      return buildSlugMap(entries.map((e) => ({
        id: e.id,
        title: e.data.properties.Name,
        scope: e.collection === 'posts' ? e.data.properties.Section ?? '' : '',
      })));
    });
    if (!import.meta.env.DEV) slugMaps.set(collection, cached);
  }
  return cached;
}

export async function slugFor(entry: BookEntry | PostEntry): Promise<string> {
  return (await slugMap(entry.collection)).get(entry.id) ?? slugify(entry.data.properties.Name);
}

export async function hrefFor(entry: BookEntry | PostEntry): Promise<string> {
  const section = entry.collection === 'books' ? 'readings' : entry.data.properties.Section;
  return `/${section}/${await slugFor(entry)}/`;
}

// The Notion loader's content-layer cache can leave previously-synced entries
// in stale positions (it only repositions pages whose last_edited_time
// changed), so post lists must sort explicitly rather than trust collection
// order. Undated posts sink to the bottom; same-day posts fall back to title
// (numeric-aware, descending) so "Part 2" sits above "Part 1".
const titleCollator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/** Sort comparator: newest post first. */
export function byDateDesc(a: PostEntry, b: PostEntry): number {
  const aTime = dateStart(a.data.properties.Date)?.getTime() ?? -Infinity;
  const bTime = dateStart(b.data.properties.Date)?.getTime() ?? -Infinity;
  if (aTime !== bTime) return bTime > aTime ? 1 : -1;
  return titleCollator.compare(b.data.properties.Name ?? '', a.data.properties.Name ?? '');
}

/** The book's ISBN without hyphens or spaces, or null. */
export function isbnOf(entry: BookEntry): string | null {
  return normalizeIsbn(entry.data.properties.ISBN);
}

/** Notes at least this long get a ribbon on the shelf. */
const LONG_NOTE_WORDS = 130;

export interface NoteInfo {
  words: number;
  minutes: number;
  long: boolean;
  excerpt: string;
  /** Link text that says what the reader will find. */
  label: string;
}

const notes = new Map<string, { html: string; info: NoteInfo }>();

export function noteInfo(entry: BookEntry): NoteInfo {
  const html = entry.rendered?.html?.trim() ?? '';
  const cached = notes.get(entry.id);
  if (cached?.html === html) return cached.info;
  const { words, minutes } = readingStats(html);
  const long = words >= LONG_NOTE_WORDS;
  const info = {
    words,
    minutes,
    long,
    // Callouts start with their icon; drop it.
    excerpt: excerpt(html, 200).replace(/^(\p{Extended_Pictographic}\uFE0F?\s*)+/u, ''),
    label: long ? `Read my notes · ${minutes} min` : words > 0 ? 'Read my short note' : 'Book details',
  };
  notes.set(entry.id, { html, info });
  return info;
}

/** Finished or in-progress books have their own page; want-to-read ones don't. */
export function hasPage(entry: BookEntry): boolean {
  return ['read', 'reading'].includes(entry.data.properties.Status ?? '');
}

/** Sort comparator: most recently finished first, undated last. */
export function byDateReadDesc(a: BookEntry, b: BookEntry): number {
  const time = (e: BookEntry) => dateStart(e.data.properties['Date Read'])?.getTime() ?? -Infinity;
  const [aTime, bTime] = [time(a), time(b)];
  return aTime === bTime ? 0 : bTime > aTime ? 1 : -1;
}
