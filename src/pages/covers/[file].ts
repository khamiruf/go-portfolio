import type { APIRoute, GetStaticPaths } from 'astro';
import { getCollection } from 'astro:content';
import { getCover } from '../../lib/covers';

export const getStaticPaths = (async () => {
  const covers = await Promise.all((await getCollection('books')).map(getCover));
  // File names are content hashes, so books sharing a cover share a file.
  const files = new Map<string, Buffer>();
  for (const cover of covers) {
    if (cover?.bytes) files.set(cover.src.replace('/covers/', ''), cover.bytes);
  }
  return [...files].map(([file, bytes]) => ({ params: { file }, props: { bytes } }));
}) satisfies GetStaticPaths;

export const GET: APIRoute = ({ props }) =>
  new Response(new Uint8Array(props.bytes), { headers: { 'Content-Type': 'image/webp' } });
