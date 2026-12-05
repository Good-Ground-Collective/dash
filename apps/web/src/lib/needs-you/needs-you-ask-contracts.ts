import { z } from 'zod';

const timestampSchema = z.iso.datetime({ offset: true }).pipe(z.coerce.date());

export const needsYouAskOptionSchema = z.object({
  label: z.string(),
  description: z.string().optional(),
  preview: z
    .string()
    .optional()
    .describe('Code or a mockup to compare the options by, in plain text.'),
});

export const needsYouAskQuestionSchema = z.object({
  question: z.string(),
  header: z.string().describe('A short label shown as a chip.'),
  multiSelect: z.boolean().default(false),
  options: z.array(needsYouAskOptionSchema),
  recommended: z
    .string()
    .optional()
    .describe('The label of the option the agent suggests.'),
});

/** An open question an agent asked, as Mission Control puts it on the item that asks the person. */
export const needsYouAskSchema = z.object({
  context: z
    .string()
    .describe(
      'Markdown written by the agent, so it is untrusted and shown through a safe subset.',
    ),
  links: z
    .object({
      repository: z.string().optional(),
      branch: z.string().optional(),
      ticket: z.string().optional(),
      pullRequest: z.string().optional(),
    })
    .optional()
    .describe('Where the question comes from.'),
  questions: z.array(needsYouAskQuestionSchema).min(1).max(4),
  blocking: z.boolean(),
  questionId: z
    .uuid()
    .describe('The id of the `agent.question` message, which an answer names.'),
  openedAt: timestampSchema.describe('When the agent asked this question.'),
});

export type NeedsYouAskOption = z.infer<typeof needsYouAskOptionSchema>;
export type NeedsYouAskQuestion = z.infer<typeof needsYouAskQuestionSchema>;
export type NeedsYouAsk = z.infer<typeof needsYouAskSchema>;
