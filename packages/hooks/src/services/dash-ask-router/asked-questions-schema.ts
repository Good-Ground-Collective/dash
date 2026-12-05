import { z } from 'zod';

const optionalText = z
  .string()
  .optional()
  .transform((value) => (value === '' ? undefined : value));

/** The `questions` of an `AskUserQuestion` call, with the keys `agent.question` carries and empty descriptions and previews dropped. */
export const askedQuestionsSchema = z.array(
  z.looseObject({
    question: z.string(),
    header: z.string(),
    multiSelect: z.boolean().optional(),
    options: z.array(
      z.looseObject({
        label: z.string(),
        description: optionalText,
        preview: optionalText,
      }),
    ),
  }),
);

export type AskedQuestions = z.output<typeof askedQuestionsSchema>;
