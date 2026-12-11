import { z } from 'zod';

import type { AgentQuestionRecord } from '#src/questions/contracts/agent-question-record.ts';
import {
  type QuestionClosedState,
  questionClosedStateSchema,
} from '#src/questions/contracts/question-closed-state.ts';
import { agentQuestionStatusSchema } from '#src/questions/definitions/agent-question-status/agent-question-status.ts';

const closedStatusSchema = agentQuestionStatusSchema.exclude(['open']);

const closedOutcomes = {
  answered: 'answered',
  delivered: 'answered',
  withdrawn: 'withdrawn',
  cancelled: 'cancelled',
} as const;

/** The body of a 409 for a question that is no longer open. */
export const questionClosedResponseSchema = z.object({
  statusCode: z.literal(409),
  code: z.literal('QUESTION_CLOSED'),
  error: z.string(),
  message: z.string(),
  closed: questionClosedStateSchema,
});

/** Fastify answers with `statusCode` and `code`. */
export class QuestionSignInRequiredError extends Error {
  override name = 'QuestionSignInRequiredError';
  readonly statusCode = 401;
  readonly code = 'SIGN_IN_REQUIRED';

  constructor() {
    super('Sign in to Dash as a person to answer a question.');
  }
}

/** Fastify answers with `statusCode` and `code`. */
export class QuestionNotFoundError extends Error {
  override name = 'QuestionNotFoundError';
  readonly statusCode = 404;
  readonly code = 'QUESTION_NOT_FOUND';

  constructor() {
    super('No agent is asking a question under that item.');
  }
}

/** Fastify answers with `statusCode` and `code`. */
export class QuestionNotYoursError extends Error {
  override name = 'QuestionNotYoursError';
  readonly statusCode = 403;
  readonly code = 'QUESTION_NOT_YOURS';

  constructor() {
    super('Only the person whose agent asked can answer.');
  }
}

/** Answers 409 with `closed`, how the question ended, so a card can say where it was settled. */
export class QuestionClosedError extends Error {
  override name = 'QuestionClosedError';
  readonly statusCode = 409;
  readonly code = 'QUESTION_CLOSED';
  readonly closed: QuestionClosedState;

  constructor(question: AgentQuestionRecord) {
    super('This question is no longer open to an answer.');
    const closed: QuestionClosedState = {
      outcome: closedOutcomes[closedStatusSchema.parse(question.status)],
      answeredIn: question.answeredIn,
    };
    if (question.answer !== null) {
      closed.answers = question.answer.payload.answers;
    }
    this.closed = closed;
  }
}

/** Answers 409 in the shape of `QuestionClosedError`, for a permission ask answered after its `expiresAt`. The ask is still open until the hook withdraws it, so `closed` reports it as withdrawn, answered nowhere. */
export class QuestionExpiredError extends Error {
  override name = 'QuestionExpiredError';
  readonly statusCode = 409;
  readonly code = 'QUESTION_CLOSED';
  readonly closed: QuestionClosedState = {
    outcome: 'withdrawn',
    answeredIn: null,
  };

  constructor() {
    super('This permission ask has expired and can no longer be answered.');
  }
}

/** Fastify answers with `statusCode` and `code`. */
export class AnswerDecisionRequiredError extends Error {
  override name = 'AnswerDecisionRequiredError';
  readonly statusCode = 400;
  readonly code = 'ANSWER_DECISION_REQUIRED';

  constructor() {
    super('A permission ask is answered with a decision, allow or deny.');
  }
}

/** Fastify answers with `statusCode` and `code`. */
export class AnswerDecisionNotAskedError extends Error {
  override name = 'AnswerDecisionNotAskedError';
  readonly statusCode = 400;
  readonly code = 'ANSWER_DECISION_NOT_ASKED';

  constructor() {
    super('Only a permission ask takes a decision.');
  }
}

/** Fastify answers with `statusCode` and `code`. */
export class AnswerCountMismatchError extends Error {
  override name = 'AnswerCountMismatchError';
  readonly statusCode = 400;
  readonly code = 'ANSWER_COUNT_MISMATCH';

  constructor(props: { asked: number; given: number }) {
    super(
      `The question has ${String(props.asked)} part(s) and the answer has ${String(props.given)}; send one entry per question, in order.`,
    );
  }
}

/** Fastify answers with `statusCode` and `code`. */
export class AnswerLabelNotOfferedError extends Error {
  override name = 'AnswerLabelNotOfferedError';
  readonly statusCode = 400;
  readonly code = 'ANSWER_LABEL_NOT_OFFERED';

  constructor(props: { label: string; question: string }) {
    super(`“${props.label}” is not offered by “${props.question}”.`);
  }
}

/** Fastify answers with `statusCode` and `code`. */
export class AnswerTooManyLabelsError extends Error {
  override name = 'AnswerTooManyLabelsError';
  readonly statusCode = 400;
  readonly code = 'ANSWER_TOO_MANY_LABELS';

  constructor(props: { question: string }) {
    super(`“${props.question}” takes one option, not several.`);
  }
}

/** A batch needs content or an artifact that has not arrived yet. The mailbox route answers it with a 409 that lists them, and the sender keeps its files and tries again. */
export class MailboxContentMissingError extends Error {
  override name = 'MailboxContentMissingError';
  readonly hashes: string[];
  readonly artifactIds: string[];

  constructor(props: { hashes: string[]; artifactIds: string[] }) {
    super(
      'Content or artifacts this batch needs have not arrived. Upload the content, send the artifacts, and send the batch again.',
    );
    this.hashes = props.hashes;
    this.artifactIds = props.artifactIds;
  }
}
