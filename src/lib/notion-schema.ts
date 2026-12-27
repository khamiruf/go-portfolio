import { z } from 'zod';
import { clampNumber } from './content';

const fileSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('external'), external: z.object({ url: z.url() }) }),
  z.object({ type: z.literal('file'), file: z.object({ url: z.url() }) }),
]);
export type NotionFile = z.infer<typeof fileSchema>;

export function fileToUrl(file: NotionFile | null | undefined): string | undefined {
  return file?.type === 'external' ? file.external.url : file?.type === 'file' ? file.file.url : undefined;
}

const dateSchema = z.object({
  start: z.string(),
  end: z.string().nullable().default(null),
  time_zone: z.string().nullable().default(null),
}).nullable();
const commonProperties = {
  Name: z.string(),
  Tags: z.array(z.string()),
  Published: z.boolean(),
};
export const bookSchema = z.object({
  cover: fileSchema.nullable(),
  properties: z.object({
    ...commonProperties,
    Author: z.string(),
    Translator: z.string(),
    ISBN: z.string(),
    Progress: z.number().nullable().transform(value => clampNumber(value, 100)),
    Pages: z.number().nullable().optional(),
    Status: z.string().nullable(),
    Rating: z.number().nullable().transform(value => clampNumber(value, 5)),
    'Date Read': dateSchema,
  }),
});
export const postSchema = z.object({
  cover: fileSchema.nullable(),
  properties: z.object({
    ...commonProperties,
    Date: dateSchema,
    Section: z.string().nullable(),
  }),
});
