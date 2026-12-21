import { z } from 'zod';
import { taskQuestionSchema } from '#lib/api/tasks/task-contracts.ts';

const benchChoiceSchema = z
  .preprocess(
    (value) => (value === '' ? undefined : value),
    z.uuid().optional(),
  )
  .describe('The bench picked in the box, or nothing for the default bench.');

/** The Research box and the Follow up box: a question, and the bench to run it on. */
export const taskQuestionFormSchema = z.object({
  question: taskQuestionSchema,
  benchId: benchChoiceSchema,
});

export const taskIdFormSchema = z.object({ taskId: z.uuid() });
