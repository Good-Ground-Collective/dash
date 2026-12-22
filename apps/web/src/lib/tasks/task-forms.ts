import { z } from 'zod';
import { taskQuestionSchema } from '#lib/api/tasks/task-contracts.ts';

const benchChoiceSchema = z
  .preprocess(
    (value) => (value === '' ? undefined : value),
    z.uuid().optional(),
  )
  .describe('The bench picked in the box, or nothing for the default bench.');

const kindChoiceSchema = z
  .preprocess(
    (value) => (value === '' ? undefined : value),
    z.enum(['research', 'chat']).optional(),
  )
  .describe('Research, or a chat when the box offered one and it was picked.');

/** The Research box and the Follow up box: a question, the bench to run it on, and whether it starts a chat. */
export const taskQuestionFormSchema = z.object({
  question: taskQuestionSchema,
  benchId: benchChoiceSchema,
  kind: kindChoiceSchema,
});

export const taskIdFormSchema = z.object({ taskId: z.uuid() });
