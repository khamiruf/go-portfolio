// @ts-check
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

// https://astro.build/config
export default defineConfig({
  output: 'static',
  site: 'https://khamiruf.com',
  integrations: [sitemap()],
  image: {
    // Images in posts and notes are downloaded and optimized at build time.
    // This is deliberately broad: Notion serves files from several hosts, and
    // any host missing here would be hotlinked instead — Notion's S3 URLs expire
    // after an hour. With static output there is no runtime image endpoint, so the
    // breadth has no request-forgery exposure.
    remotePatterns: [{ protocol: 'https' }],
    service: { entrypoint: './src/lib/image-service.ts' },
  },
});
