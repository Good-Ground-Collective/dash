import {
  agentAnswer,
  agentArtifact,
  agentQuestion,
  agentReport,
  missionDecision,
  missionHandoff,
  missionObservation,
  missionProblem,
  QuestionCheck,
} from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import { agentHeartbeatIssueSchema } from '#src/agents/contracts/agent-heartbeat.ts';
import { PermissionAsk } from '#src/questions/definitions/permission-ask/permission-ask.ts';
import {
  MailboxEnvelopeSize,
  type JsonEnvelope,
  type KeptEnvelope,
} from '#src/questions/definitions/mailbox-envelope-size/mailbox-envelope-size.ts';

/**
 * The most envelopes the mailbox route accepts. Its body limit is computed from this, so raising
 * it raises the accepted body size.
 */
export const maxMailboxMessages = 100;

/** An `agent.question` whose recommended label is, for every question, one of that question's options, whose artifacts are listed once each, whose option variants name a listed artifact, and whose permission block, when it has one, sits on a single question offering exactly "Allow once" and "Deny" and expires at most 16 minutes after it was emitted. */
export const mailboxQuestionSchema = agentQuestion.schema
  .check(({ value, issues }) => {
    for (const {
      path,
      message,
    } of QuestionCheck.recommendedAndArtifactProblems(value.payload)) {
      issues.push({
        code: 'custom',
        input: value,
        path: ['payload', ...path.split('.')],
        message,
      });
    }
  })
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

/** A `mission.decision`, `mission.problem`, `mission.observation` or `mission.handoff` an agent sends to be kept for its epic or initiative. */
export const mailboxNoteSchema = z.discriminatedUnion('kind', [
  missionDecision.schema,
  missionProblem.schema,
  missionObservation.schema,
  missionHandoff.schema,
]);

export type MailboxNote = z.output<typeof mailboxNoteSchema>;

export type MailboxReport = z.output<typeof agentReport.schema>;

const noteKinds: ReadonlySet<string> = new Set([
  missionDecision.kind,
  missionProblem.kind,
  missionObservation.kind,
  missionHandoff.kind,
]);

export const mailboxInvalidReasonSchema = z
  .enum([
    'malformed',
    'unknown-kind',
    'unknown-question',
    'id-in-use',
    'too-large',
    'note-too-long',
    'observation-limit',
    'unknown-replaces',
    'report-limit',
  ])
  .describe(
    '`malformed` is not a valid `agent.question`, `agent.artifact`, an `agent.answer` an agent may send, a mission note or an `agent.report`, or a question that names an artifact its session did not make or a variant it does not have. `unknown-kind` is a kind this route does not take, `unknown-question` is an answer for a question this key never asked, `id-in-use` is a question or artifact id another key already stored, a note id another person stored, or a report id another workspace stored, and `too-large` is an envelope over the per-envelope cap (the largest of the biggest `agent.question`, `agent.artifact`, `agent.answer`, mission note and `agent.report` the standards accept, rounded up to the next 64 KiB) or one whose unknown fields add more than 64 KiB to what the schema keeps. `note-too-long` is a note whose text fields add up to more than 500 characters, `observation-limit` is a fourth observation for the same scope and ticket, and `unknown-replaces` is a note whose `replaces` names no current note of the same kind and scope. `report-limit` is a report from a session that has already filed as many as it may.',
  );

export type MailboxInvalidReason = z.infer<typeof mailboxInvalidReasonSchema>;

/** One envelope of a batch, sorted into a question to store, an artifact to take in, an answer to apply, a note or a report to keep, or the reason it can't be. */
export type MailboxItem =
  | { valid: true; kind: 'question'; message: MailboxQuestion }
  | { valid: true; kind: 'artifact'; message: MailboxArtifact }
  | { valid: true; kind: 'answer'; message: MailboxAnswer }
  | { valid: true; kind: 'note'; message: MailboxNote }
  | { valid: true; kind: 'report'; message: MailboxReport }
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

/** Parses an envelope of a known kind and checks what it kept against the unknown-field budget. */
class KnownKindEnvelope {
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
    return KnownKindEnvelope.item(mailboxAnswerSchema, envelope, (message) => ({
      valid: true,
      kind: 'answer',
      message,
    }));
  }

  if (noteKinds.has(kind.data.kind)) {
    return KnownKindEnvelope.item(mailboxNoteSchema, envelope, (message) => ({
      valid: true,
      kind: 'note',
      message,
    }));
  }

  if (kind.data.kind === agentArtifact.kind) {
    return KnownKindEnvelope.item(
      mailboxArtifactSchema,
      envelope,
      (message) => ({ valid: true, kind: 'artifact', message }),
    );
  }

  if (kind.data.kind === agentReport.kind) {
    return KnownKindEnvelope.item(agentReport.schema, envelope, (message) => ({
      valid: true,
      kind: 'report',
      message,
    }));
  }

  if (kind.data.kind !== agentQuestion.kind) {
    return { valid: false, reason: 'unknown-kind', issues: [] };
  }

  return KnownKindEnvelope.item(mailboxQuestionSchema, envelope, (message) => ({
    valid: true,
    kind: 'question',
    message,
  }));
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

const noteResultSchema = z
  .object({
    outcome: z.enum(['created', 'duplicate']),
    noteId: z.uuid(),
  })
  .describe(
    'A note stored for the first time, or one its owner already stored.',
  );

const reportResultSchema = z
  .object({
    outcome: z.enum(['created', 'duplicate']),
    reportId: z.uuid(),
  })
  .describe(
    'A report stored for the first time, or one its workspace already stored.',
  );

export const mailboxResultSchema = z.union([
  questionResultSchema,
  artifactResultSchema,
  noteResultSchema,
  reportResultSchema,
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
