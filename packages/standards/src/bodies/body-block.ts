import { z } from 'zod';

/** One ordered, lossless block of a body. Every body format lists its own `kinds`; the heading and markdown rules are the same for all of them. */
export function bodyBlockSchema<
  const Kinds extends readonly [string, ...string[]],
>(kinds: Kinds) {
  return z.object({
    kind: z.enum(kinds).describe('Which section of the body this block is.'),
    heading: z
      .string()
      .min(1)
      .optional()
      .describe(
        'The heading text, or the details summary for a Guided Walkthrough or LLM Context block. Absent on a preamble.',
      ),
    markdown: z
      .string()
      .min(1)
      .describe(
        'The block exactly as written, with its heading line, details wrapper, blank lines and line endings.',
      ),
  });
}

/** A `- [ ]` or `- [x]` checklist item. */
export const checklistItem = z.object({
  text: z.string().describe('The checklist item text, trimmed.'),
  done: z.boolean().describe('Whether the box is checked.'),
});
