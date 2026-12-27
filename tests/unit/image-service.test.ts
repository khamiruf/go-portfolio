import { expect, it } from 'vitest';
import sharp from 'sharp';
import service from '../../src/lib/image-service';
type ImageConfig = Parameters<typeof service.transform>[2];

it('transforms image bytes with the eagerly loaded image library and strips metadata', async () => {
  const input = await sharp({ create: { width: 200, height: 100, channels: 3, background: '#b8a8d8' } }).png().withMetadata().toBuffer();
  const result = await service.transform(input, { src: 'https://example.com/photo.png', width: 80, height: 40, format: 'webp', quality: 80 }, {} as ImageConfig, {} as Parameters<typeof service.transform>[3]);
  const image = await sharp(result.data).metadata();
  expect(image.width).toBe(80);
  expect(image.height).toBe(40);
  expect(image.format).toBe('webp');
  expect(image.exif).toBeUndefined();
});

it('converts an HEVC-compressed HEIC photo without a native HEVC plugin', async () => {
  const { readFile } = await import('node:fs/promises');
  // Synthetic solid-color fixture, not a downloaded photograph.
  const input = await readFile('tests/fixtures/solid.heic');
  const result = await service.transform(input, { src: 'https://example.com/photo.heic', width: 32, height: 24, format: 'webp', quality: 80 }, {} as ImageConfig, {} as Parameters<typeof service.transform>[3]);
  const image = await sharp(result.data).metadata();
  expect(image.format).toBe('webp');
  expect(image.width).toBe(32);
  expect(image.height).toBe(24);
});
