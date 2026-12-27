import sanitizeHtml from 'sanitize-html';
import { readFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import sharp from 'sharp';
import { hasTemporaryImageCredentials, isSafeImageSource } from './image-policy.mjs';

/**
 * Slugify a title the way the previous site did, so existing URLs keep working:
 * lowercase, apostrophes dropped (not hyphenated), everything else collapsed to
 * single hyphens. e.g. "I'm Glad My Mom Died" -> "im-glad-my-mom-died".
 */
export function slugify(title: string): string {
  return title
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

type NotionDate = { start: Date | string; end: Date | string | null; time_zone: string | null } | null;

export function dateStart(d: NotionDate): Date | null {
  if (!d || !d.start) return null;
  const date = d.start instanceof Date ? d.start : new Date(d.start);
  return Number.isFinite(date.getTime()) ? date : null;
}

// en-CA formats as YYYY-MM-DD. Dates are shown in Singapore time: a Notion
// date-only value parses as UTC midnight (still the same day at UTC+8), and a
// date with a time no longer slips back a day when it falls before 08:00 SGT.
const siteDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Singapore',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** "2026-06-10" style. */
export function isoDate(d: Date | null): string {
  if (!d || !Number.isFinite(d.getTime())) return '';
  return siteDate.format(d);
}

const longSiteDate = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Singapore',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

/** "9 Oct 2026" style. */
export function longDate(d: Date | null): string {
  return d && Number.isFinite(d.getTime()) ? longSiteDate.format(d) : '';
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
};

/** Decode character references (rehype emits e.g. `&#x26;` for "&"). */
function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (match, ref: string) => {
    if (ref[0] === '#') {
      const code = ref[1] === 'x' || ref[1] === 'X' ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    return NAMED_ENTITIES[ref.toLowerCase()] ?? match;
  });
}

/**
 * Plain-text summary of rendered HTML — for meta descriptions and RSS. The
 * result is unescaped text; Astro and @astrojs/rss escape it on output.
 */
export function excerpt(html: string, max = 160): string {
  const text = plainText(html)
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > max ? `${text.slice(0, max - 1).replace(/[\s.,;:]+\S*$/, '')}…` : text;
}

/** Strip active content at the final HTML boundary, not at each caller. */
export function sanitizeContent(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: [...sanitizeHtml.defaults.allowedTags, 'img', 'figure', 'figcaption', 'details', 'summary',
      'math', 'semantics', 'annotation', 'mrow', 'mi', 'mo', 'mn', 'mtext', 'mspace',
      'msup', 'msub', 'msubsup', 'mover', 'munder', 'munderover', 'msqrt', 'mroot',
      'mfrac', 'mtable', 'mtr', 'mtd', 'menclose', 'mpadded', 'mphantom', 'mstyle',
      'mmultiscripts', 'mprescripts', 'none', 'ms',
    ],
    allowedAttributes: {
      '*': ['id', 'class', 'lang', 'dir'],
      a: ['href', 'title', 'target', 'rel'],
      img: ['src', 'alt', 'width', 'height', 'loading', 'decoding'],
      th: ['scope', 'colspan', 'rowspan'],
      td: ['colspan', 'rowspan'],
      code: ['class'],
      math: ['xmlns', 'display'],
      annotation: ['encoding'],
      mi: ['mathvariant'], mn: ['mathvariant'], mtext: ['mathvariant'],
      mo: ['fence', 'separator', 'stretchy', 'symmetric', 'largeop', 'movablelimits', 'minsize', 'maxsize', 'lspace', 'rspace'],
      mspace: ['width', 'height', 'depth'],
      mstyle: ['displaystyle', 'scriptlevel', 'mathvariant'],
      mtable: ['rowspacing', 'columnspacing', 'rowalign', 'columnalign'],
      mtd: ['columnalign', 'rowalign', 'columnspan', 'rowspan'],
      menclose: ['notation'],
      mpadded: ['width', 'height', 'depth', 'lspace', 'voffset'],
    },
    allowedSchemes: ['https', 'http', 'mailto', 'tel'],
    allowedSchemesByTag: { img: ['https'] },
    allowProtocolRelative: false,
    transformTags: {
      a: (tagName, attribs) => ({
        tagName,
        attribs: attribs.target?.toLowerCase() === '_blank' ? { ...attribs, rel: 'noopener noreferrer' } : attribs,
      }),
    },
  });
}

function plainText(html: string): string {
  // Insert boundaries before stripping tags so adjacent blocks remain words.
  return decodeEntities(sanitizeHtml(html.replace(/<(?:br|\/p|\/div|\/li|\/h[1-6])\b/gi, ' $&'), {
    allowedTags: [], allowedAttributes: {},
  }));
}

interface SlugEntry { id: string; title: string; scope: string }

/** Resolve every collision, including collisions with previously suffixed titles. */
export function buildSlugMap(entries: SlugEntry[]): Map<string, string> {
  const map = new Map<string, string>();
  const taken = new Set<string>();
  for (const entry of [...entries].sort((a, b) => a.id.localeCompare(b.id))) {
    const shortId = entry.id.replace(/-/g, '').slice(0, 6);
    const base = slugify(entry.title) || shortId;
    let slug = base;
    let attempt = 0;
    while (taken.has(`${entry.scope}/${slug}`)) {
      slug = `${base}-${shortId}${attempt ? `-${attempt + 1}` : ''}`;
      attempt++;
    }
    taken.add(`${entry.scope}/${slug}`);
    map.set(entry.id, slug);
  }
  return map;
}

const sizeCache = new Map<string, Promise<{ width: number; height: number } | null>>();
const PUBLIC_DIR = resolve(process.cwd(), 'public');

/**
 * Intrinsic size of a file under public/, or null if it can't be read. The
 * path comes from post HTML, so refuse anything that resolves outside public/
 * (e.g. `/assets/%2e%2e/%2e%2e/...`).
 */
function publicImageSize(path: string) {
  let cached = sizeCache.get(path);
  if (!cached) {
    let file: string;
    try {
      file = resolve(PUBLIC_DIR, `.${decodeURIComponent(path)}`);
    } catch {
      return Promise.resolve(null); // malformed percent-encoding
    }
    if (!file.startsWith(PUBLIC_DIR + sep)) return Promise.resolve(null);
    cached = readFile(file)
      .then((buf) => sharp(buf).metadata())
      .then((m) => (m.width && m.height ? { width: m.width, height: m.height } : null))
      .catch(() => null);
    sizeCache.set(path, cached);
  }
  return cached;
}

/**
 * Post-process rendered Notion HTML:
 * - Legacy images live in public/assets and were referenced by absolute URL so
 *   Notion would accept them. Strip the host back to a root-relative path so
 *   they resolve on any domain and are served straight from the build output.
 * - Lazy-load every image after the first (the first is likely above the fold)
 *   and decode off the main thread.
 * - Give local images intrinsic width/height so the page doesn't jump as they
 *   arrive.
 */
export async function prepareHtml(
  html: string,
  optimize?: (src: string) => Promise<{ src: string; width?: number; height?: number }>,
): Promise<string> {
  const localized = sanitizeContent(html).replace(
    /\ssrc="https?:\/\/(?:khamiruf\.com|khamiruf\.pages\.dev)(\/assets\/[^"]+)"/g,
    ' src="$1"',
  );
  const tags = [...localized.matchAll(/<img\b[^>]*>/g)];
  const replacements = await Promise.all(
    tags.map(async ([originalTag], i) => {
      let tag = originalTag;
      let attrs = '';
      const source = tag.match(/\ssrc="([^"]+)"/)?.[1];
      if (source && optimize) {
        const image = await optimize(decodeEntities(source));
        // Escape the one replaced attribute; the rest has already been sanitized.
        const escaped = image.src.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
        tag = tag.replace(/\ssrc="[^"]+"/, () => ` src="${escaped}"`);
        if (image.width && image.height) {
          tag = tag.replace(/\s(?:width|height)="[^"]*"/g, '');
          attrs += ` width="${image.width}" height="${image.height}"`;
        }
      }
      const finalSource = tag.match(/\ssrc="([^"]+)"/)?.[1];
      if (finalSource && (!isSafeImageSource(decodeEntities(finalSource)) || hasTemporaryImageCredentials(decodeEntities(finalSource)))) {
        throw new Error('Image source must be local or HTTPS, without temporary credentials');
      }
      if (!/\salt=/.test(tag)) attrs += ' alt=""';
      if (i > 0 && !/\sloading=/.test(tag)) attrs += ' loading="lazy"';
      if (!/\sdecoding=/.test(tag)) attrs += ' decoding="async"';
      const src = tag.match(/\ssrc="(\/assets\/[^"]+)"/)?.[1];
      if (src && !/\swidth=/.test(tag)) {
        const size = await publicImageSize(src);
        if (size) attrs += ` width="${size.width}" height="${size.height}"`;
      }
      return tag.replace(/^<img\b/, `<img${attrs}`);
    }),
  );
  let i = 0;
  return localized.replace(/<img\b[^>]*>/g, () => replacements[i++]);
}

/** Word count + read time (~200 wpm, min 1) from rendered HTML. */
export function readingStats(html: string): { words: number; minutes: number } {
  const text = plainText(html);
  const words = text.split(/\s+/).filter(Boolean).length;
  const minutes = Math.max(1, Math.round(words / 200));
  return { words, minutes };
}


/** Clamp optional CMS numbers before they become CSS or ARIA values. */
export function clampNumber(value: number | null | undefined, max: number): number | null {
  return value == null || !Number.isFinite(value) ? null : Math.min(max, Math.max(0, value));
}

export function normalizeIsbn(value: string | undefined): string | null {
  const isbn = value?.replace(/[-\s]/g, '').toUpperCase() ?? '';
  return /^(?:\d{9}[\dX]|\d{13})$/.test(isbn) ? isbn : null;
}
