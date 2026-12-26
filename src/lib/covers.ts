// Book covers, downloaded at build time and served from this site by
// src/pages/covers/[file].ts. Visitors used to load them from OpenLibrary, whose
// redirects through archive.org can be slow, stall, or hit a per-visitor limit.
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { fileToUrl } from 'notion-astro-loader';
import sharp from 'sharp';
import { isbnOf, type BookEntry } from './notion';

export interface Cover {
  src: string;
  width: number;
  height: number;
  /** WebP data; missing when `src` had to stay remote. */
  bytes?: Buffer;
}

// Kept beside Astro's own cache, which Cloudflare Pages preserves between
// builds. OpenLibrary limits cover requests per IP, so avoid repeating them.
export const CACHE_DIR = 'node_modules/.astro';
const COVER_DIR = `${CACHE_DIR}/covers-v1`;
const TIMEOUT_MS = 15_000;
/** Stop asking after this long in total, so a stalled server can't hold up a build. */
const BUDGET_MS = 90_000;
const CONCURRENCY = 6;
/** Twice the height covers are shown at on the shelf. */
const MAX_HEIGHT = 640;

const digest = (data: string | Buffer) => createHash('sha256').update(data).digest('hex').slice(0, 16);

let deadline = 0;

/** Fetch with a timeout, one retry, and the shared time budget. */
export async function get(url: string): Promise<Response> {
  // The dev server runs for hours, so only builds have a budget.
  if (import.meta.env.DEV) deadline = Infinity;
  else deadline ||= Date.now() + BUDGET_MS;
  const attempt = () => {
    const left = deadline - Date.now();
    if (left <= 0) throw new Error('time budget spent');
    return fetch(url, { signal: AbortSignal.timeout(Math.min(TIMEOUT_MS, left)) });
  };
  // OpenLibrary drops connections now and then; retry those once, but not
  // timeouts, which would only stall again.
  const res = await attempt().catch((err) => {
    if (err?.name === 'TimeoutError') throw err;
    return attempt();
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res;
}

let active = 0;
const waiting: (() => void)[] = [];
async function limited<T>(task: () => Promise<T>): Promise<T> {
  if (active >= CONCURRENCY) await new Promise<void>((resolve) => waiting.push(resolve));
  else active++;
  try {
    return await task();
  } finally {
    const next = waiting.shift();
    if (next) next(); // hands over this slot
    else active--;
  }
}

async function download(url: string, cacheFile: string): Promise<Cover> {
  const toCover = async (bytes: Buffer): Promise<Cover> => {
    // Decodes the whole image, so a file cut short by a killed build is rejected.
    const { info } = await sharp(bytes).raw().toBuffer({ resolveWithObject: true });
    return { src: `/covers/${digest(bytes)}.webp`, width: info.width, height: info.height, bytes };
  };
  try {
    return await toCover(await readFile(cacheFile));
  } catch {
    // Not cached yet, or unreadable: download it.
  }
  const original = Buffer.from(await (await get(url)).arrayBuffer());
  const { width = 0, height = 0 } = await sharp(original).metadata();
  // OpenLibrary occasionally serves a 1×1 blank instead of a 404.
  if (width < 20 || height < 20) throw new Error('blank image');
  const bytes = await sharp(original)
    .rotate()
    .flatten({ background: '#fff' })
    .resize({ height: MAX_HEIGHT, withoutEnlargement: true })
    .webp({ quality: 82 })
    .toBuffer();
  try {
    await mkdir(COVER_DIR, { recursive: true });
    // Renamed into place, so nothing ever reads a half-written file.
    const temp = `${cacheFile}.${randomUUID()}.tmp`;
    await writeFile(temp, bytes);
    await rename(temp, cacheFile);
  } catch (err) {
    console.warn(`[covers] could not write cache: ${err}`);
  }
  return toCover(bytes);
}

interface Source {
  url: string;
  cacheKey: string;
  /** Signed Notion URLs expire, so they must never reach the page. */
  expires: boolean;
}

function sourcesOf(entry: BookEntry): Source[] {
  const sources: Source[] = [];
  const isbn = isbnOf(entry);
  if (isbn) {
    const url = `https://covers.openlibrary.org/b/isbn/${isbn}-L.jpg?default=false`;
    sources.push({ url, cacheKey: isbn, expires: false });
  }
  const url = fileToUrl(entry.data.cover);
  if (url) {
    const expires = entry.data.cover?.type === 'file';
    // Signed URLs change on every fetch, but their path is stable. In external
    // URLs the query can be what identifies the image.
    sources.push({ url, cacheKey: expires ? url.split('?')[0] : url, expires });
  }
  return sources;
}

async function resolveCover(entry: BookEntry): Promise<Cover | null> {
  let remote: Cover | null = null;
  for (const { url, cacheKey, expires } of sourcesOf(entry)) {
    try {
      return await limited(() => download(url, `${COVER_DIR}/${digest(cacheKey)}.webp`));
    } catch (err) {
      console.warn(`[covers] "${entry.data.properties.Name}": ${err}`);
      // Unless there is no image there, the visitor's browser may have better luck.
      const gone = err instanceof Error && /HTTP 40[04]|blank image/.test(err.message);
      if (!gone && !expires) remote ??= { src: url, width: 2, height: 3 };
    }
  }
  return remote;
}

const covers = new Map<string, Promise<Cover | null>>();

/**
 * A book's cover: OpenLibrary's for its ISBN, else the Notion page cover, else
 * null. Never throws, so a missing cover can't fail a build.
 */
export function getCover(entry: BookEntry): Promise<Cover | null> {
  // Keyed by what decides the cover, so the dev server notices changes.
  const key = `${entry.id} ${entry.data.properties.ISBN} ${fileToUrl(entry.data.cover)}`;
  let cover = covers.get(key);
  if (!cover) covers.set(key, (cover = resolveCover(entry)));
  return cover;
}
