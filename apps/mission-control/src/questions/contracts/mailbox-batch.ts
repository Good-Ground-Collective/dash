import { agentQuestion } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import { agentHeartbeatIssueSchema } from '#src/agents/contracts/agent-heartbeat.ts';

/**
 * The most envelopes the mailbox route accepts. Its body limit is computed from this, so raising
 * it raises the accepted body size.
 */
export const maxMailboxMessages = 100;

/** An `agent.question` whose recommended label is, for every question, one of that question's options. */
export const mailboxQuestionSchema = agentQuestion.schema.refine(
  ({ payload }) =>
    payload.questions.every(
      ({ recommended, options }) =>
        recommended === undefined ||
        options.some(({ label }) => label === recommended),
    ),
  {
    path: ['payload', 'questions'],
    message: 'A recommended label must be one of the question’s options.',
  },
);

export type MailboxQuestion = z.output<typeof mailboxQuestionSchema>;

export const mailboxInvalidReasonSchema = z
  .enum(['malformed', 'unknown-kind', 'not-yet-supported', 'id-in-use'])
  .describe(
    '`malformed` is not a valid `agent.question`, `unknown-kind` is a kind this route does not take, `not-yet-supported` is a kind it knows but does not take yet, and `id-in-use` is a question id another key already stored.',
  );

export type MailboxInvalidReason = z.infer<typeof mailboxInvalidReasonSchema>;

/** One envelope of a batch, sorted into a question to store or the reason it can't be. */
export type MailboxItem =
  | { valid: true; message: MailboxQuestion }
  | {
      valid: false;
      reason: MailboxInvalidReason;
      issues: z.infer<typeof agentHeartbeatIssueSchema>[];
    };

const envelopeKindSchema = z.object({ kind: z.string() });

const mailboxItemSchema = z.unknown().transform((envelope): MailboxItem => {
  const kind = envelopeKindSchema.safeParse(envelope);
  if (!kind.success) {
    return {
      valid: false,
      reason: 'malformed',
      issues: [{ path: 'kind', message: 'An envelope needs a `kind`.' }],
    };
  }
  if (kind.data.kind === 'agent.answer') {
    return { valid: false, reason: 'not-yet-supported', issues: [] };
  }
  if (kind.data.kind !== agentQuestion.kind) {
    return { valid: false, reason: 'unknown-kind', issues: [] };
  }

  const parsed = mailboxQuestionSchema.safeParse(envelope);
  return parsed.success
    ? { valid: true, message: parsed.data }
    : {
        valid: false,
        reason: 'malformed',
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      };
});

export const mailboxBatchSchema = z.object({
  messages: z
    .array(mailboxItemSchema)
    .min(1)
    .max(maxMailboxMessages)
    .describe(
      'Each envelope is checked on its own, so one that fails validation or is of a kind this route does not take is reported in its result without refusing the rest.',
    ),
});

export const mailboxResultSchema = z.discriminatedUnion('outcome', [
  z
    .object({ outcome: z.literal('created'), questionId: z.uuid() })
    .describe('Stored for the first time.'),
  z
    .object({ outcome: z.literal('duplicate'), questionId: z.uuid() })
    .describe('This key already stored the question.'),
  z
    .object({
      outcome: z.literal('invalid'),
      reason: mailboxInvalidReasonSchema,
      issues: z.array(agentHeartbeatIssueSchema),
    })
    .describe('Nothing was stored.'),
]);

export type MailboxResult = z.infer<typeof mailboxResultSchema>;

export const mailboxResultsSchema = z.object({
  results: z
    .array(mailboxResultSchema)
    .describe('One per envelope sent, in the same order.'),
});
