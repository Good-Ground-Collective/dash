import { z } from 'zod';

import { reviewPickLimits } from '#src/review-picks/definitions/review-pick-limits/review-pick-limits.ts';

const pickedHunkSchema = z.object({
  ref: z.string().describe('The ref of a hunk in the diff, such as `h3`.'),
  reason: z
    .string()
    .describe(
      'One plain sentence, under 160 characters, on why a person should read this hunk.',
    ),
});

/** What the model returns, before Dash checks it against the diff: any number of picks, any length of reason. */
export const reviewPickRawAnswerSchema = z.object({
  picks: z.array(pickedHunkSchema),
});

/** What the model is asked for, shaped for strict structured output: every field is required and there are at most five picks. There is no minimum, since a pull request can have fewer than three hunks. */
export const reviewPickAnswerSchema = z.object({
  picks: z
    .array(pickedHunkSchema)
    .max(reviewPickLimits.maxPicks)
    .describe(
      'The hunks most worth a careful read, most important first. Fewer than three only when the diff has fewer hunks.',
    ),
});

/** The model's answer as the JSON text it arrives in, parsed to a raw answer. */
export const reviewPickAnswerFromTextSchema = z
  .string()
  .transform((text, context) => {
    try {
      return JSON.parse(text);
    } catch {
      context.addIssue({ code: 'custom', message: 'Expected JSON text' });
      return z.NEVER;
    }
  })
  .pipe(reviewPickRawAnswerSchema);

export type ReviewPickRawAnswer = z.infer<typeof reviewPickRawAnswerSchema>;
