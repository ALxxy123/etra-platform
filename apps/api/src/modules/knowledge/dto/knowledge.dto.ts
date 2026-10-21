import { KnowledgeCategory } from '@prisma/client';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import {
  CONTENT_FLAGS,
  KNOWLEDGE_KEY_PATTERN,
  KNOWLEDGE_LOCALES,
  MAX_BODY_LENGTH,
  MAX_TITLE_LENGTH,
} from '../knowledge-content';

const key = z.string().regex(KNOWLEDGE_KEY_PATTERN);
const locale = z.enum(KNOWLEDGE_LOCALES);
const category = z.nativeEnum(KnowledgeCategory);

export const createDraftSchema = z
  .object({
    key,
    locale,
    category,
    title: z.string().trim().min(1).max(MAX_TITLE_LENGTH),
    body: z.string().trim().min(1).max(MAX_BODY_LENGTH),
    sourceUrl: z.string().url().max(300).optional(),
    sourceRef: z.string().max(200).optional(),
  })
  .strict();
export class CreateDraftDto extends createZodDto(createDraftSchema) {}

export const approveSchema = z
  .object({
    /** Every flag the checker raised, named by the reviewer. Naming a flag is the acknowledgement. */
    acknowledgedFlags: z.array(z.enum(CONTENT_FLAGS)).max(CONTENT_FLAGS.length).default([]),
    /** "I compared this text with the public page." Required for source-derived and financial/legal text. */
    confirmedAgainstSource: z.boolean().default(false),
  })
  .strict();
export class ApproveDto extends createZodDto(approveSchema) {}

export const rejectSchema = z.object({ reason: z.string().trim().min(3).max(500) }).strict();
export class RejectDto extends createZodDto(rejectSchema) {}

export const listEntriesSchema = z.object({
  locale: locale.optional(),
  category: category.optional(),
  published: z.enum(['true', 'false']).optional(),
});
export class ListEntriesQueryDto extends createZodDto(listEntriesSchema) {}

export const answerableSchema = z.object({ key, locale });
export class AnswerableQueryDto extends createZodDto(answerableSchema) {}

/** Output of `scripts/kb-extract-public-sources.mjs`, imported by an admin as DRAFT revisions only. */
export const importSchema = z
  .object({
    schema: z.literal('etra-public-content/1'),
    pages: z
      .array(
        z
          .object({
            key,
            locale,
            category,
            title: z.string().min(1).max(MAX_TITLE_LENGTH),
            text: z.string().min(1).max(MAX_BODY_LENGTH),
            sourceUrl: z.string().url().max(300),
            sourceFile: z.string().max(200).optional(),
          })
          .strip(),
      )
      .min(1)
      .max(50),
  })
  .strip();
export class ImportDto extends createZodDto(importSchema) {}
