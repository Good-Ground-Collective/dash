import {
  agentAnswer,
  agentArtifact,
  agentQuestion,
} from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import { agentHeartbeatIssueSchema } from '#src/agents/contracts/agent-heartbeat.ts';
import { JsonSizeBound } from '#src/platform/services/json-size-bound/json-size-bound.ts';
import { PermissionAsk } from '#src/questions/definitions/permission-ask/permission-ask.ts';

/**
 * The most envelopes the mailbox route accepts. Its body limit is computed from this, so raising
 * it raises the accepted body size.
 */
export const maxMailboxMessages = 100;

const envelopeCapStepBytes = 64 * 1024;

/**
 * The most bytes of unknown fields an envelope may carry beyond what its schema keeps. Small fields
 * from newer minor versions, or added by hand, pass; padding does not.
 */
export const maxMailboxUnknownBytes = 64 * 1024;

/**
 * The most bytes one envelope of any kind may take as JSON: the larger of the biggest
 * `agent.question` and the biggest `agent.artifact` the standards accept, rounded up to the next
 * 64 KiB. The route's body limit is computed from this, so raising it raises the accepted body size.
 */
export const maxMailboxEnvelopeBytes =
  Math.ceil(
    Math.max(
      JsonSizeBound.maxBytes(agentQuestion.schema),
      JsonSizeBound.maxBytes(agentArtifact.schema),
    ) / envelopeCapStepBytes,
  ) * envelopeCapStepBytes;

/** An `agent.question` whose recommended label is, for every question, one of that question's options, whose artifacts are listed once each, whose option variants name a listed artifact, and whose permission block, when it has one, sits on a single question offering exactly "Allow once" and "Deny" and expires at most 16 minutes after it was emitted. */
export const mailboxQuestionSchema = agentQuestion.schema
  .refine(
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
  )
  .refine(
    ({ payload }) =>
      new Set(payload.artifacts?.map(({ artifactId }) => artifactId)).size ===
      (payload.artifacts?.length ?? 0),
    {
      path: ['payload', 'artifacts'],
      message: 'An artifact may be listed once.',
    },
  )
  .refine(
    ({ payload }) =>
      payload.questions.every(({ options }) =>
        options.every(
          ({ variant }) =>
            variant === undefined ||
            payload.artifacts?.some(
              ({ artifactId }) => artifactId === variant.artifactId,
            ) === true,
        ),
      ),
    {
      path: ['payload', 'questions'],
      message: 'An option variant must name an artifact listed in `artifacts`.',
    },
  )
  .refine(
    ({ payload }) =>
      payload.permission === undefined ||
      PermissionAsk.hasOnlyAllowAndDeny(payload),
    {
      path: ['payload', 'questions'],
      message:
        'A permission ask has exactly one question with the options “Allow once” and “Deny”.',
    },
  )
  .refine((message) => PermissionAsk.expiresWithinLifetime(message), {
    path: ['payload', 'permission', 'expiresAt'],
    message:
      'A permission ask expires at most 16 minutes after it was emitted.',
  });

export type MailboxQuestion = z.output<typeof mailboxQuestionSchema>;

/** An `agent.artifact` whose widths are distinct and whose variant keys are unique. */
export const mailboxArtifactSchema = agentArtifact.schema
  .refine(
    ({ payload }) => new Set(payload.widths).size === payload.widths.length,
    { path: ['payload', 'widths'], message: 'Widths must be distinct.' },
  )
  .refine(
    ({ payload }) =>
      new Set(payload.variants.map(({ key }) => key)).size ===
      payload.variants.length,
    {
      path: ['payload', 'variants'],
      message: 'Variant keys must be unique within the artifact.',
    },
  );

export type MailboxArtifact = z.output<typeof mailboxArtifactSchema>;

/** An `agent.answer` an agent sends: the question was answered in the terminal or withdrawn. An answer given in Dash travels the other way, and `cancelled` is Dash's to give. */
export const mailboxAnswerSchema = agentAnswer.schema.extend({
  payload: agentAnswer.payload.extend({
    outcome: z.enum(['answered', 'withdrawn']),
    answeredIn: z.literal('terminal'),
  }),
});

export type MailboxAnswer = z.output<typeof mailboxAnswerSchema>;

export const mailboxInvalidReasonSchema = z
  .enum([
    'malformed',
    'unknown-kind',
    'unknown-question',
    'id-in-use',
    'too-large',
  ])
  .describe(
    '`malformed` is not a valid `agent.question`, `agent.artifact` or an `agent.answer` an agent may send, or a question that names an artifact its session did not make or a variant it does not have. `unknown-kind` is a kind this route does not take, `unknown-question` is an answer for a question this key never asked, `id-in-use` is a question or artifact id another key already stored, and `too-large` is an envelope over the per-envelope cap (the larger of the biggest `agent.question` and `agent.artifact` the standards accept, rounded up to the next 64 KiB) or one whose unknown fields add more than 64 KiB to what the schema keeps.',
  );

export type MailboxInvalidReason = z.infer<typeof mailboxInvalidReasonSchema>;

/** One envelope of a batch, sorted into a question to store, an artifact to take in, an answer to apply, or the reason it can't be. */
export type MailboxItem =
  | { valid: true; kind: 'question'; message: MailboxQuestion }
  | { valid: true; kind: 'artifact'; message: MailboxArtifact }
  | { valid: true; kind: 'answer'; message: MailboxAnswer }
  | {
      valid: false;
      reason: MailboxInvalidReason;
      issues: z.infer<typeof agentHeartbeatIssueSchema>[];
    };

const envelopeKindSchema = z.object({ kind: z.string() });

/** What an envelope that failed its schema reports. */
class MailboxMalformed {
  static item(error: z.ZodError): MailboxItem {
    return {
      valid: false,
      reason: 'malformed',
      issues: error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    };
  }
}

/** An envelope as it arrived in the request body. */
type JsonEnvelope = z.infer<ReturnType<typeof z.json>>;

/** An envelope after its schema parsed it, which drops the fields it doesn't know. */
type KeptEnvelope = MailboxQuestion | MailboxArtifact | MailboxAnswer;

/** Sizes an envelope against the per-envelope cap and the unknown-field budget. */
class MailboxEnvelopeSize {
  static bytes(value: JsonEnvelope | KeptEnvelope): number {
    return Buffer.byteLength(JSON.stringify(value) ?? '');
  }

  static overCap(envelope: JsonEnvelope): MailboxItem | undefined {
    const bytes = MailboxEnvelopeSize.bytes(envelope);
    return bytes > maxMailboxEnvelopeBytes
      ? MailboxEnvelopeSize.tooLarge(
          `An envelope may take at most ${maxMailboxEnvelopeBytes} bytes; this one takes ${bytes}.`,
        )
      : undefined;
  }

  static overUnknownBudget(
    envelope: JsonEnvelope,
    kept: KeptEnvelope,
  ): MailboxItem | undefined {
    const unknown =
      MailboxEnvelopeSize.bytes(envelope) - MailboxEnvelopeSize.bytes(kept);
    return unknown > maxMailboxUnknownBytes
      ? MailboxEnvelopeSize.tooLarge(
          `Unknown fields may add at most ${maxMailboxUnknownBytes} bytes; these add ${unknown}.`,
        )
      : undefined;
  }

  private static tooLarge(message: string): MailboxItem {
    return {
      valid: false,
      reason: 'too-large',
      issues: [{ path: '', message }],
    };
  }
}

/** Parses an envelope of a known kind and checks what it kept against the unknown-field budget. */
class MailboxEnvelopeParse {
  static item<Message extends KeptEnvelope>(
    schema: z.ZodType<Message>,
    envelope: JsonEnvelope,
    valid: (message: Message) => MailboxItem,
  ): MailboxItem {
    const parsed = schema.safeParse(envelope);
    if (!parsed.success) {
      return MailboxMalformed.item(parsed.error);
    }
    return (
      MailboxEnvelopeSize.overUnknownBudget(envelope, parsed.data) ??
      valid(parsed.data)
    );
  }
}

const mailboxItemSchema = z.json().transform((envelope): MailboxItem => {
  const tooLarge = MailboxEnvelopeSize.overCap(envelope);
  if (tooLarge !== undefined) {
    return tooLarge;
  }

  const kind = envelopeKindSchema.safeParse(envelope);
  if (!kind.success) {
    return {
      valid: false,
      reason: 'malformed',
      issues: [{ path: 'kind', message: 'An envelope needs a `kind`.' }],
    };
  }
  if (kind.data.kind === agentAnswer.kind) {
    return MailboxEnvelopeParse.item(
      mailboxAnswerSchema,
      envelope,
      (message) => ({ valid: true, kind: 'answer', message }),
    );
  }
  if (kind.data.kind === agentArtifact.kind) {
    return MailboxEnvelopeParse.item(
      mailboxArtifactSchema,
      envelope,
      (message) => ({ valid: true, kind: 'artifact', message }),
    );
  }
  if (kind.data.kind !== agentQuestion.kind) {
    return { valid: false, reason: 'unknown-kind', issues: [] };
  }

  return MailboxEnvelopeParse.item(
    mailboxQuestionSchema,
    envelope,
    (message) => ({ valid: true, kind: 'question', message }),
  );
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

const questionResultSchema = z.discriminatedUnion('outcome', [
  z
    .object({ outcome: z.literal('created'), questionId: z.uuid() })
    .describe(
      'A question stored for the first time, or an answer that closed its open question.',
    ),
  z
    .object({ outcome: z.literal('duplicate'), questionId: z.uuid() })
    .describe(
      'This key already stored the question, or the answer found the question already closed.',
    ),
  z
    .object({
      outcome: z.literal('invalid'),
      reason: mailboxInvalidReasonSchema,
      issues: z.array(agentHeartbeatIssueSchema),
    })
    .describe('Nothing was stored.'),
]);

const artifactResultSchema = z
  .object({
    outcome: z.enum(['created', 'duplicate']),
    artifactId: z.uuid(),
    version: z.number().int(),
    status: z
      .enum(['pending', 'accepted', 'rejected'])
      .describe(
        'Where the version stands. `rejected` carries its problems to the agent as an `artifact.status` in its inbox.',
      ),
  })
  .describe(
    'An `agent.artifact` stored for the first time, or one this key already stored.',
  );

export const mailboxResultSchema = z.union([
  questionResultSchema,
  artifactResultSchema,
]);

export type MailboxResult = z.infer<typeof mailboxResultSchema>;

/** Answered with a 409 when content or an artifact the batch needs has not arrived, so the sender keeps its files and tries again; nothing about the batch is wrong. */
export const mailboxMissingSchema = z.object({
  statusCode: z.literal(409),
  code: z.literal('ARTIFACT_CONTENT_MISSING'),
  error: z.literal('Conflict'),
  message: z.string(),
  hashes: z
    .array(z.string())
    .describe('The sha256 of content that was not uploaded for this key.'),
  artifactIds: z
    .array(z.uuid())
    .describe(
      'The artifacts a question names that have not arrived for this key.',
    ),
});

export const mailboxResultsSchema = z.object({
  results: z
    .array(mailboxResultSchema)
    .describe('One per envelope sent, in the same order.'),
});
