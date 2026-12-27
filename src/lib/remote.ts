/** Remote build inputs are explicit: the build also holds the Notion token. */
const HOSTS = new Set([
  'covers.openlibrary.org', 'openlibrary.org',
  'prod-files-secure.s3.us-west-2.amazonaws.com',
  's3.us-west-2.amazonaws.com', 'file.notion.so', 'www.notion.so',
  'khamiruf.com', 'khamiruf.pages.dev',
]);

function isCoverArchive(url: URL): boolean {
  if (url.hostname === 'archive.org') {
    return /^\/download\/(?:[a-z]_covers_\d+\/[a-z]_covers_\d+_\d+\.zip|olcovers\d+\/olcovers\d+-[SML]\.zip)\/\d+-[SML]\.(?:jpg|png|webp)$/.test(url.pathname);
  }
  if (/^ia\d+\.(?:us|eu)\.archive\.org$/.test(url.hostname) && url.pathname === '/view_archive.php') {
    return /^\/\d+\/items\/(?:[a-z]_covers_\d+\/[a-z]_covers_\d+_\d+\.zip|olcovers\d+\/olcovers\d+-[SML]\.zip)$/.test(url.searchParams.get('archive') ?? '') &&
      /^\d+-[SML]\.(?:jpg|png|webp)$/.test(url.searchParams.get('file') ?? '');
  }
  return false;
}

export function allowedRemoteUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password &&
      (!url.port || url.port === '443') && (HOSTS.has(url.hostname) || isCoverArchive(url)) &&
      (url.hostname !== 's3.us-west-2.amazonaws.com' || url.pathname.startsWith('/secure.notion-static.com/'));
  } catch { return false; }
}

/** Validate each redirect and cap decoded response size and total request time. */
async function fetchBounded(url: string, timeoutMs: number, maxBytes: number, prefixBytes?: number): Promise<Response> {
  const signal = AbortSignal.timeout(timeoutMs);
  for (let redirects = 0; redirects <= 4; redirects++) {
    if (!allowedRemoteUrl(url)) throw new Error('Remote source is not allowed');
    const response = await fetch(url, { signal, redirect: 'manual', ...(prefixBytes ? { headers: { Range: `bytes=0-${prefixBytes - 1}` } } : {}) });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      await response.body?.cancel();
      if (!location) throw new Error('Redirect without a location');
      url = new URL(location, url).href;
      continue;
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`HTTP ${response.status}`);
    }
    const totalBytes = Number(response.headers.get('content-range')?.match(/\/(\d+)$/)?.[1] ?? response.headers.get('content-length'));
    if (totalBytes > maxBytes) {
      await response.body?.cancel();
      throw new Error('Remote file is too large');
    }
    const reader = response.body?.getReader();
    if (!reader) throw new Error('Empty remote response');
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        const chunk = prefixBytes ? value.subarray(0, prefixBytes - size) : value;
        size += chunk.byteLength;
        if (size > maxBytes) throw new Error('Remote file is too large');
        chunks.push(chunk);
        if (prefixBytes && size >= prefixBytes) break;
      }
    } finally {
      await reader.cancel();
    }
    return new Response(Buffer.concat(chunks), { headers: response.headers });
  }
  throw new Error('Too many redirects');
}

export function fetchRemote(url: string, timeoutMs: number, maxBytes = 20 * 1024 * 1024): Promise<Response> {
  return fetchBounded(url, timeoutMs, maxBytes);
}

/** Read a bounded header prefix, even when a server ignores Range. */
export function fetchRemotePrefix(url: string, timeoutMs: number, prefixBytes = 256 * 1024): Promise<Response> {
  return fetchBounded(url, timeoutMs, 20 * 1024 * 1024, prefixBytes);
}
