import { z } from 'zod';

const sourceLineSchema = z.number().int().min(1).max(2_097_152);

/** Where a comment attaches in a document: the passage by its text and surroundings, and the Markdown source lines of the blocks it sits in. The frame builds it from the rendered text, so the quote reads as a person saw it, with whitespace collapsed; the lines are what the agent edits. */
export const artifactTextAnchorSchema = z.object({
  quote: z
    .string()
    .min(1)
    .max(2000)
    .refine((text) => text.isWellFormed())
    .describe('The passage the comment is about.'),
  prefix: z
    .string()
    .max(200)
    .refine((text) => text.isWellFormed())
    .describe('The text just before the quote, empty at the start.'),
  suffix: z
    .string()
    .max(200)
    .refine((text) => text.isWellFormed())
    .describe('The text just after the quote, empty at the end.'),
  sourceLines: z
    .object({
      start: sourceLineSchema.describe(
        'The first line of the Markdown source.',
      ),
      end: sourceLineSchema.describe('The last line, never before `start`.'),
    })
    .refine(({ start, end }) => end >= start),
});

export type ArtifactTextAnchor = z.infer<typeof artifactTextAnchorSchema>;
