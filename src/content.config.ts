import { defineCollection } from 'astro:content';
import { createNotionLoader, createNotionFetch } from './lib/notion-loader';
import { bookSchema, postSchema } from './lib/notion-schema';

const NOTION_TOKEN = import.meta.env.NOTION_TOKEN;

// Fail fast with a readable message instead of an opaque Notion API error.
const requiredEnv = {
  NOTION_TOKEN,
  NOTION_BOOKS_DB: import.meta.env.NOTION_BOOKS_DB,
  NOTION_POSTS_DB: import.meta.env.NOTION_POSTS_DB,
};
const missing = Object.entries(requiredEnv)
  .filter(([, v]) => !v)
  .map(([k]) => k);
if (missing.length > 0) {
  throw new Error(`Missing ${missing.join(', ')}. Copy .env.example to .env (see SETUP.md).`);
}

const notionFetch = createNotionFetch();

const books = defineCollection({
  loader: createNotionLoader({
    auth: NOTION_TOKEN,
    fetch: notionFetch,
    database_id: import.meta.env.NOTION_BOOKS_DB,
    sorts: [{ property: 'Date Read', direction: 'descending' }],
  }),
  schema: bookSchema,
});

const posts = defineCollection({
  loader: createNotionLoader({
    auth: NOTION_TOKEN,
    fetch: notionFetch,
    database_id: import.meta.env.NOTION_POSTS_DB,
    sorts: [{ property: 'Date', direction: 'descending' }],
  }),
  schema: postSchema,
});

export const collections = { books, posts };
