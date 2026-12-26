// Build-time data for the bookshelf view: spine colours sampled from each cover
// and a thickness from the page count. Everything here is decorative, so any
// network failure falls back to defaults instead of failing the build.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileToUrl } from 'notion-astro-loader';
import sharp from 'sharp';
import { isbnOf, openLibraryCover, type BookEntry } from './notion';

type RGB = [number, number, number];

interface CoverInfo {
  /** Cover width / height. */
  ratio: number;
  spine: string;
  ink: string;
  band: string;
  bandInk: string;
}

export interface Spine extends CoverInfo {
  /** Thickness in px. */
  width: number;
  /** Height as a fraction of the shelf height, so the row looks uneven. */
  height: number;
  /** Which of the three typographic layouts to use. */
  style: number;
}

interface Cache {
  covers: Record<string, CoverInfo>;
  pages: Record<string, number>;
}

// Kept beside Astro's own cache, which Cloudflare Pages preserves between
// builds. Open Library limits cover requests per IP, so avoid repeating them.
const CACHE_DIR = 'node_modules/.astro';
const CACHE_FILE = `${CACHE_DIR}/spines-v2.json`;
const TIMEOUT_MS = 10_000;
/** Stop asking after this long in total, so a stalled server can't hold up a build. */
const BUDGET_MS = 60_000;
const CONCURRENCY = 6;

// Pure black: one of pure black/white always reaches 4.5:1 on any colour.
const BLACK: RGB = [0, 0, 0];
const WHITE: RGB = [255, 255, 255];
/** Spines for books without a usable cover: the site's section colours. */
const FALLBACKS: RGB[] = [[184, 168, 216], [232, 185, 190], [191, 216, 203], [229, 213, 138], [184, 209, 220]];

const hex = (c: RGB) => `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
const distance = (a: RGB, b: RGB) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
const saturation = (c: RGB) => Math.max(...c) - Math.min(...c);

function luminance(c: RGB): number {
  const [r, g, b] = c.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio. */
function contrast(a: RGB, b: RGB): number {
  const [lo, hi] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (hi + 0.05) / (lo + 0.05);
}

const blackOrWhite = (bg: RGB) => (contrast(BLACK, bg) > contrast(WHITE, bg) ? BLACK : WHITE);

function hash(s: string): number {
  let n = 7;
  for (const ch of s) n = (n * 31 + ch.charCodeAt(0)) >>> 0;
  return n;
}

function fallbackCover(id: string): CoverInfo {
  const n = hash(id);
  const bg = FALLBACKS[n % FALLBACKS.length];
  const band = FALLBACKS[(n + 2) % FALLBACKS.length];
  return { ratio: 0.66, spine: hex(bg), ink: hex(BLACK), band: hex(band), bandInk: hex(BLACK) };
}

/** Deterministic k-means: seeds are the colours farthest from each other. */
function palette(pixels: RGB[], k = 8): { colours: RGB[]; labels: number[] } {
  let colours: RGB[] = [pixels[0]];
  const nearest = pixels.map((p) => distance(p, colours[0]));
  while (colours.length < k) {
    let far = 0;
    for (let i = 1; i < pixels.length; i++) if (nearest[i] > nearest[far]) far = i;
    if (nearest[far] === 0) break; // fewer than k distinct colours
    const seed = pixels[far];
    colours.push(seed);
    pixels.forEach((p, i) => (nearest[i] = Math.min(nearest[i], distance(p, seed))));
  }
  const labels = new Array<number>(pixels.length).fill(0);
  for (let round = 0; round < 8; round++) {
    const sums = colours.map(() => [0, 0, 0, 0]);
    pixels.forEach((p, i) => {
      let best = 0;
      for (let c = 1; c < colours.length; c++) {
        if (distance(p, colours[c]) < distance(p, colours[best])) best = c;
      }
      labels[i] = best;
      const s = sums[best];
      s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; s[3]++;
    });
    colours = colours.map((c, i) => {
      const [r, g, b, n] = sums[i];
      return n ? [Math.round(r / n), Math.round(g / n), Math.round(b / n)] : c;
    });
  }
  return { colours, labels };
}

async function analyseCover(image: Buffer): Promise<CoverInfo> {
  const { width = 0, height = 0 } = await sharp(image).metadata();
  // Open Library occasionally serves a 1×1 blank instead of a 404.
  if (width < 20 || height < 20) throw new Error('cover too small');

  const W = 48;
  const H = 72;
  const raw = await sharp(image)
    .flatten({ background: '#fff' })
    .toColourspace('srgb')
    .resize(W, H, { fit: 'fill' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const ch = raw.info.channels;
  const pixels: RGB[] = [];
  for (let i = 0; i < raw.data.length; i += ch) {
    // Greyscale images can come back with a single channel.
    pixels.push(ch >= 3 ? [raw.data[i], raw.data[i + 1], raw.data[i + 2]] : [raw.data[i], raw.data[i], raw.data[i]]);
  }

  const { colours, labels } = palette(pixels);
  // Share of the whole cover, and of the strip beside the hinge: on a printed
  // book that strip usually runs on round the spine.
  const area = colours.map(() => 0);
  const edge = colours.map(() => 0);
  const [from, to] = [1, 5];
  labels.forEach((c, i) => {
    area[c] += 1 / labels.length;
    const x = i % W;
    if (x >= from && x < to) edge[c] += 1 / ((to - from) * H);
  });

  const used = colours.map((c, i) => ({ c, score: area[i] + edge[i], area: area[i] }));
  const spine = used.reduce((a, b) => (b.score > a.score ? b : a)).c;
  const visible = used.filter((u) => u.area > 0.01).map((u) => u.c);
  const pick = (options: RGB[], rate: (c: RGB) => number) =>
    options.reduce<RGB | null>((a, b) => (a && rate(a) >= rate(b) ? a : b), null);

  const ink =
    pick(visible.filter((c) => contrast(c, spine) >= 4.5), (c) => saturation(c) + contrast(c, spine) * 8) ??
    blackOrWhite(spine);
  const band = pick(visible.filter((c) => distance(c, spine) > 60 ** 2), saturation) ?? ink;

  return {
    ratio: Math.round(Math.min(0.8, Math.max(0.55, width / height)) * 1000) / 1000,
    spine: hex(spine),
    ink: hex(ink),
    band: hex(band),
    bandInk: hex(blackOrWhite(band)),
  };
}

async function get(url: string, deadline: number): Promise<Response> {
  const attempt = () => {
    const left = deadline - Date.now();
    if (left <= 0) throw new Error('time budget spent');
    return fetch(url, { signal: AbortSignal.timeout(Math.min(TIMEOUT_MS, left)) });
  };
  // Open Library drops connections now and then; retry those once, but not
  // timeouts, which would only stall again.
  const res = await attempt().catch((err) => {
    if (err?.name === 'TimeoutError') throw err;
    return attempt();
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res;
}

async function readCache(): Promise<Cache> {
  try {
    const cache = JSON.parse(await readFile(CACHE_FILE, 'utf8'));
    return { covers: cache.covers ?? {}, pages: cache.pages ?? {} };
  } catch {
    return { covers: {}, pages: {} };
  }
}

/** Page counts by ISBN, in one request. */
async function fetchPageCounts(isbns: string[], deadline: number): Promise<Record<string, number>> {
  if (isbns.length === 0) return {};
  const keys = isbns.map((i) => `ISBN:${i}`).join(',');
  const res = await get(`https://openlibrary.org/api/books?format=json&jscmd=data&bibkeys=${keys}`, deadline);
  const data = (await res.json()) as Record<string, { number_of_pages?: number }>;
  const counts: Record<string, number> = {};
  for (const [key, book] of Object.entries(data)) {
    if (book.number_of_pages) counts[key.replace('ISBN:', '')] = book.number_of_pages;
  }
  return counts;
}

/** Spine data for each book, keyed by entry id. */
export async function getSpines(entries: BookEntry[]): Promise<Map<string, Spine>> {
  const cache = await readCache();
  const deadline = Date.now() + BUDGET_MS;

  const unknown = entries
    .filter((e) => !e.data.properties.Pages)
    .map(isbnOf)
    .filter((i): i is string => !!i && !cache.pages[i]);
  try {
    Object.assign(cache.pages, await fetchPageCounts(unknown, deadline));
  } catch (err) {
    console.warn(`[spines] page counts unavailable, using default widths: ${err}`);
  }

  const spines = new Map<string, Spine>();
  const queue = [...entries];
  const worker = async () => {
    for (let entry = queue.shift(); entry; entry = queue.shift()) {
      const isbn = isbnOf(entry);
      const url = isbn ? openLibraryCover(isbn, 'M') : fileToUrl(entry.data.cover);
      // Notion's own file URLs are re-signed on every fetch, but the path is
      // stable. In external URLs the query can be what identifies the image.
      const key = isbn ?? (entry.data.cover?.type === 'file' ? url?.split('?')[0] : url);
      let cover = key ? cache.covers[key] : undefined;
      if (!cover && key && url) {
        try {
          cover = await analyseCover(Buffer.from(await (await get(url, deadline)).arrayBuffer()));
          cache.covers[key] = cover;
        } catch (err) {
          console.warn(`[spines] no colours for "${entry.data.properties.Name}": ${err}`);
        }
      }
      const pages = entry.data.properties.Pages || (isbn && cache.pages[isbn]) || 250;
      const n = hash(entry.id);
      spines.set(entry.id, {
        ...(cover ?? fallbackCover(entry.id)),
        width: Math.round(Math.min(64, Math.max(28, 20 + pages * 0.075))),
        height: 0.9 + (n % 11) / 100,
        style: n % 3,
      });
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  try {
    await mkdir(CACHE_DIR, { recursive: true });
    await writeFile(CACHE_FILE, JSON.stringify(cache));
  } catch (err) {
    console.warn(`[spines] could not write cache: ${err}`);
  }
  return spines;
}
