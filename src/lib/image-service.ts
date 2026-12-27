// Astro's sharp service, capping the long edge so full-resolution Notion
// uploads are scaled down at build time.
import type { LocalImageService } from 'astro';
import sharpService from 'astro/assets/services/sharp';
import sharp from 'sharp';
import decodeHeic from 'heic-decode';

const MAX_EDGE = 1800;
const QUALITY: Record<string, number> = { low: 25, mid: 50, high: 80, max: 100 };

const service: LocalImageService = {
  ...sharpService,
  // Codecs stay build-only. The explicit pipeline also supports HEIC inputs
  // when the portable native binary does not include an HEVC decoder.
  async transform(input, options) {
    const format = options.format ?? 'webp';
    if (format === 'svg') return { data: input, format };
    const quality = typeof options.quality === 'number'
      ? options.quality
      : (QUALITY[options.quality ?? 'high'] ?? 80);
    let pipeline = sharp(input, { animated: true, limitInputPixels: 40_000_000 });
    const metadata = await pipeline.metadata();
    // Sharp's portable binaries omit the HEVC decoder. Notion accepts iPhone
    // HEIC uploads, so decode those at build time with the bundled WASM codec.
    if (metadata.format === 'heif' && metadata.compression === 'hevc') {
      if (!metadata.width || !metadata.height || metadata.width * metadata.height > 40_000_000) {
        throw new Error('HEIC image exceeds the pixel limit');
      }
      const decoded = await decodeHeic({ buffer: input });
      pipeline = sharp(Buffer.from(decoded.data), {
        raw: { width: decoded.width, height: decoded.height, channels: 4 },
      });
    }
    const data = await pipeline
      .rotate()
      .resize({ width: options.width, height: options.height, fit: 'inside', withoutEnlargement: true })
      .toFormat(format, { quality })
      .toBuffer();
    return { data, format };
  },
  async validateOptions(options, imageConfig, logger) {
    const opts = await sharpService.validateOptions!(options, imageConfig, logger);
    const { width, height } = opts;
    if (typeof width === 'number' && typeof height === 'number') {
      const scale = MAX_EDGE / Math.max(width, height);
      if (scale < 1) {
        opts.width = Math.round(width * scale);
        opts.height = Math.round(height * scale);
      }
    }
    return opts;
  },
};

export default service;
