import { agentQuestion } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

/** An open question an agent asked, shown on the Needs you item that asks the person. */
export const needsYouAskSchema = agentQuestion.payload
  .pick({ context: true, links: true, questions: true, blocking: true })
  .extend({
    questionId: z
      .uuid()
      .describe(
        'The id of the `agent.question` message, which an answer names.',
      ),
  });

export type NeedsYouAsk = z.infer<typeof needsYouAskSchema>;
