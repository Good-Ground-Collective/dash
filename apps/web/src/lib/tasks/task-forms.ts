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

const networkChoiceSchema = z
  .preprocess(
    (value) => (value === 'local' ? value : undefined),
    z.literal('local').optional(),
  )
  .describe('`local` when the Local network switch was on, else nothing.');

/** The Research box and the Follow up box: a question, the bench to run it on, whether it starts a chat, and whether that chat may use the local network, which nothing but a chat carries. */
export const taskQuestionFormSchema = z
  .object({
    question: taskQuestionSchema,
    benchId: benchChoiceSchema,
    kind: kindChoiceSchema,
    network: networkChoiceSchema,
  })
  .transform(({ network, ...form }) =>
    form.kind === 'chat' && network !== undefined ? { ...form, network } : form,
  );

export const taskIdFormSchema = z.object({ taskId: z.uuid() });
