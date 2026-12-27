import { expect, it } from 'vitest';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

async function runMigration(long = false, failAppend = false) {
  const cwd = await mkdtemp(resolve(tmpdir(), 'portfolio-migration-'));
  try {
    await mkdir(resolve(cwd, 'content/books'), { recursive: true });
    await mkdir(resolve(cwd, 'content/travel'), { recursive: true });
    await writeFile(resolve(cwd, 'content/books/book.md'), '---\ntitle: Fixture book\ndate_read: 2026-12-01\nstatus: read\n---\n');
    const body = long ? Array.from({ length: 105 }, (_, i) => `Paragraph ${i}.`).join('\n\n') : 'A fixture.';
    await writeFile(resolve(cwd, 'content/travel/post.md'), '---\ntitle: Fixture post\ndate: 2026-06-10\n---\n' + body);
    const calls = resolve(cwd, 'calls.jsonl');
    const mock = `import { appendFileSync } from 'node:fs';
      const record = (kind, payload) => appendFileSync(${JSON.stringify(calls)}, JSON.stringify({kind,payload}) + '\\n');
      export class Client {
        databases = { retrieve: async () => ({ data_sources: [{ id: 'fixture-source' }] }) };
        dataSources = { query: async () => ({ results: [], has_more: false }) };
        pages = {
          create: async payload => { record('create',payload); return { id: 'fixture-page' }; },
          update: async payload => { record('update',payload); if (payload.archived && ${failAppend}) throw Error('Fixture archive outage'); }
        };
        blocks = { children: { append: async payload => { record('append',payload); if (${failAppend}) throw Error('Fixture append outage'); } } };
      }`;
    const loader = resolve(cwd, 'mock-notion.mjs');
    const url = 'data:text/javascript;base64,' + Buffer.from(mock).toString('base64');
    await writeFile(loader, `import { registerHooks } from 'node:module';
      globalThis.fetch = () => { throw new Error('Network access is forbidden in this test'); };
      registerHooks({ resolve(specifier, context, next) {
        if (specifier === '@notionhq/client') return { url: ${JSON.stringify(url)}, shortCircuit: true };
        return next(specifier, context);
      } });`);
    let failed = false;
    try {
      execFileSync(process.execPath, ['--import', loader, resolve('scripts/migrate.mjs')], {
        cwd, stdio: 'pipe', env: { ...process.env, NOTION_TOKEN: 'fixture-only', NOTION_BOOKS_DB: 'fixture-books', NOTION_POSTS_DB: 'fixture-posts' },
      });
    } catch { failed = true; }
    return { failed, calls: (await readFile(calls, 'utf8')).trim().split('\n').map(line => JSON.parse(line)) };
  } finally { await rm(cwd, { recursive: true, force: true }); }
}

it('migrates unquoted YAML dates as ISO dates without contacting Notion', async () => {
  const { failed, calls } = await runMigration();
  expect(failed).toBe(false);
  const creates = calls.filter(call => call.kind === 'create').map(call => call.payload);
  expect(creates).toHaveLength(2);
  expect(creates[0].properties['Date Read'].date.start).toBe('2026-12-01T00:00:00.000Z');
  expect(creates[1].properties.Date.date.start).toBe('2026-06-10T00:00:00.000Z');
});

it('keeps a truncated migration private even if append and archival both fail', async () => {
  const { failed, calls } = await runMigration(true, true);
  expect(failed).toBe(true);
  const createIndex = calls.findIndex(call => call.kind === 'create' && call.payload.properties.Section);
  expect(calls[createIndex].payload.properties.Published.checkbox).toBe(false);
  expect(calls.slice(createIndex).some(call => call.kind === 'update' && call.payload.properties?.Published?.checkbox === true)).toBe(false);
});

it('publishes a long migration only after every body chunk succeeds', async () => {
  const { failed, calls } = await runMigration(true);
  expect(failed).toBe(false);
  const start = calls.findIndex(call => call.kind === 'create' && call.payload.properties.Section);
  const operations = calls.slice(start);
  expect(operations.map(call => call.kind)).toEqual(['create', 'append', 'update']);
  expect(operations[0].payload.properties.Published.checkbox).toBe(false);
  expect(operations.at(-1).payload.properties.Published.checkbox).toBe(true);
});
