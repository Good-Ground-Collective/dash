import { z } from 'zod';

/** The fields of a `question.closed` event's data that clearing a notification reads. A field of the wrong type reads as absent. */
export const questionClosedDataSchema = z.object({
  questionId: z
    .string()
    .nullish()
    .catch(null)
    .describe('The question, which is the collapse id of its permission push'),
});

export type QuestionClosedData = z.infer<typeof questionClosedDataSchema>;
