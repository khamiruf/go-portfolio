// @ts-check
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

// https://astro.build/config
export default defineConfig({
  output: 'static',
  site: 'https://khamiruf.com',
  integrations: [sitemap()],
  image: {
    // Explicit source hosts: static builds still run with deployment credentials.
    remotePatterns: [
      { protocol: 'https', hostname: 'covers.openlibrary.org' },
      { protocol: 'https', hostname: 'openlibrary.org' },
      { protocol: 'https', hostname: 'prod-files-secure.s3.us-west-2.amazonaws.com' },
      { protocol: 'https', hostname: 's3.us-west-2.amazonaws.com', pathname: '/secure.notion-static.com/**' },
      { protocol: 'https', hostname: 'file.notion.so' },
      { protocol: 'https', hostname: 'www.notion.so' },
      { protocol: 'https', hostname: 'khamiruf.com' },
      { protocol: 'https', hostname: 'khamiruf.pages.dev' },
    ],
    service: { entrypoint: new URL('./src/lib/image-service.ts', import.meta.url).pathname },
  },
});
