import { getImage } from 'astro:assets';
import sharp from 'sharp';
import { hasTemporaryImageCredentials, isSafeImageSource } from './image-policy.mjs';
import { allowedRemoteUrl, fetchRemotePrefix } from './remote';

/** Optimize article images during static rendering, accepting legacy runtime references too. */
export async function optimizePostImage(src: string): Promise<{ src: string; width?: number; height?: number }> {
  if (src.startsWith('/_image')) {
    const request = new URL(src, 'https://khamiruf.com');
    if (request.pathname === '/_image' || request.pathname === '/_image/') {
      src = request.searchParams.get('href') ?? src;
    }
  }
  if (!isSafeImageSource(src)) throw new Error('Unsafe article image source');
  // Legacy site photos already live in public/ and do not need a network trip.
  const local = src.match(/^https?:\/\/(?:khamiruf\.com|khamiruf\.pages\.dev)(\/assets\/[^?#]+)/)?.[1];
  if (local) return { src: local };
  if (!src.startsWith('https://')) return { src };
  if (!allowedRemoteUrl(src)) {
    // Unsigned external images may remain external, but temporary credentials must not ship.
    if (hasTemporaryImageCredentials(src)) throw new Error('An expiring image source is not on the build allowlist');
    return { src };
  }
  // The content loader only reads block data; this rendering phase registers
  // emitted static assets without fetching images during content synchronization.
  let dimensions: { width: number; height: number } | undefined;
  if (/\.hei[cf]$/i.test(new URL(src).pathname)) {
    // Generic header sniffers can report a HEIC tile (512×512), not the full
    // image. Read the container metadata so sizing and layout reserve its real ratio.
    const bytes = Buffer.from(await (await fetchRemotePrefix(src, 20_000)).arrayBuffer());
    const metadata = await sharp(bytes).metadata();
    if (!metadata.width || !metadata.height) throw new Error('HEIC dimensions are missing');
    dimensions = { width: metadata.width, height: metadata.height };
  }
  const image = await getImage({ src, ...(dimensions ?? { inferSize: true }), format: 'webp', quality: 80 });
  return { src: image.src, width: Number(image.options.width), height: Number(image.options.height) };
}
