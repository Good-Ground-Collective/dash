import {
  type AgentAnswer,
  agentAnswer,
} from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

/** An answer Mission Control handed over: a valid `agent.answer`, or what could be told about one that is not. */
export type PendingAnswer =
  | { status: 'valid'; answer: AgentAnswer }
  | { status: 'invalid'; questionId: string | undefined; issues: string[] };

const namedQuestionSchema = z.looseObject({
  payload: z.looseObject({ questionId: z.uuid() }),
});

const pendingAnswerSchema = z.unknown().transform((raw): PendingAnswer => {
  const parsed = agentAnswer.schema.safeParse(raw);
  if (parsed.success) {
    return { status: 'valid', answer: parsed.data };
  }

  return {
    status: 'invalid',
    questionId: namedQuestionSchema.safeParse(raw).data?.payload.questionId,
    issues: parsed.error.issues.map(
      ({ path, message }) => `${path.join('.') || '(root)'} ${message}`,
    ),
  };
});

export const pendingAnswersSchema = z.object({
  answers: z.array(pendingAnswerSchema),
});

export const answerAcknowledgementSchema = z.object({
  delivered: z.array(z.string()),
  ignoredIds: z.array(z.string()),
});

/** Which acknowledged questions Mission Control marked delivered now, and which it had already marked. */
export type AnswerAcknowledgement = z.output<
  typeof answerAcknowledgementSchema
>;
