import { z } from 'zod';

import { askedQuestionsSchema } from '#src/services/dash-ask-router/asked-questions-schema.js';

/** What the hook keeps of a routed `AskUserQuestion` it gave up on, to read the owner's terminal answer against. */
export const withdrawnAskRecordSchema = z.object({
  questionId: z
    .uuid()
    .describe('The `agent.question` the hook withdrew in Dash.'),
  questions: askedQuestionsSchema.describe(
    'The questions as the agent asked them, with the option labels the owner could pick.',
  ),
});

export type WithdrawnAskRecord = z.output<typeof withdrawnAskRecordSchema>;
