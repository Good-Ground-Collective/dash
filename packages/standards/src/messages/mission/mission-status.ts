import { z } from 'zod';

import { MessageDefinition } from '#src/envelope/message-definition.js';
import {
  harnessName,
  identifier,
} from '#src/messages/agent/agent-identifiers.js';
import {
  missionDetailSchema,
  missionGoAheadSchema,
  missionIdSchema,
  missionItemSchema,
  missionPullSchema,
  missionRunViewSchema,
  missionScopeKindSchema,
  missionSettledViewSchema,
  missionSnapshotSchema,
  missionTicketSchema,
} from '#src/messages/mission/mission-status-writer.js';
import {
  missionActionLimit,
  missionBaseLimit,
  missionBucketLimit,
  missionNextLimit,
  missionReasonCodeLength,
  missionReasonLimit,
  missionRepositoryLength,
  missionSettledLimit,
} from '#src/messages/mission/mission-vocabulary.js';

const missionAction = z
  .string()
  .min(1)
  .max(missionActionLimit)
  .describe(
    'Open on the wire: a value outside `missionActions` is read as not actionable.',
  );

const wireTicket = missionTicketSchema.extend({
  repository: z
    .string()
    .min(1)
    .max(missionRepositoryLength)
    .nullable()
    .optional()
    .describe(
      'Repository (owner/repo) the ticket belongs in; null when unset or malformed. Absent from a flight-rules that predates it.',
    ),
});

const wireGoAhead = missionGoAheadSchema.extend({
  bases: z
    .record(z.string().min(1).max(256), z.string().min(1).max(256))
    .refine((bases) => Object.keys(bases).length <= missionBaseLimit, {
      error: `At most ${missionBaseLimit} repositories.`,
    })
    .meta({ maxProperties: missionBaseLimit })
    .optional()
    .describe(
      'The branch to start from in each repository, keyed by lowercased `owner/repo`; a repository not listed uses `baseBranch`. Absent from a flight-rules that predates it.',
    ),
});

const wireItem = missionItemSchema.extend({
  ticket: wireTicket,
  action: missionAction,
  pr: missionPullSchema
    .extend({ state: z.string().min(1).max(32) })
    .nullable()
    .describe('Null when no pull request matches the ticket.'),
  reasons: z
    .array(
      z.object({
        code: z
          .string()
          .min(1)
          .max(missionReasonCodeLength)
          .describe(
            'Open on the wire: a code outside `missionReasonCodes` shows as itself.',
          ),
        detail: missionDetailSchema,
      }),
    )
    .max(missionReasonLimit),
  excludedBy: z
    .string()
    .min(1)
    .max(32)
    .nullable()
    .optional()
    .describe(
      'Why `next` leaves the item out. Absent from a flight-rules that predates it.',
    ),
});

const wireBucket = z.array(wireItem).max(missionBucketLimit);

const count = z.number().int().min(0).max(100000);

const wireRun = missionRunViewSchema
  .extend({
    goAhead: wireGoAhead,
    settled: z
      .array(missionSettledViewSchema.extend({ action: missionAction }))
      .max(missionSettledLimit),
  })
  .nullable()
  .optional()
  .describe(
    'The stored go-ahead, including the trusted review logins, and the settled items with their free-text reasons. Absent from a flight-rules that predates it.',
  );

const wireStatus = missionSnapshotSchema
  .extend({
    next: z
      .array(missionAction)
      .max(missionNextLimit)
      .describe('The agent actions present, sorted.'),
    counts: z.object({
      startable: count,
      inFlight: count,
      mergeable: count,
      awaitingHuman: count,
      blocked: count,
      done: count,
    }),
    startable: wireBucket,
    inFlight: wireBucket,
    mergeable: wireBucket,
    awaitingHuman: wireBucket,
    blocked: wireBucket,
    done: wireBucket,
    run: wireRun,
  })
  .describe(
    'The flight-rules `mission status` v1 JSON. Unknown fields are stripped.',
  );

/** One snapshot of a mission, as `flight-rules mission status` printed it, plus the session it was taken for. */
export const missionStatus = new MessageDefinition({
  kind: 'mission.status',
  version: '1.2',
  payload: z.object({
    sessionId: identifier.describe(
      'The harness session that ran `flight-rules mission status`. The v1 JSON carries no session id.',
    ),
    harness: harnessName.describe('The harness the session runs in.'),
    repository: z
      .string()
      .min(1)
      .max(256)
      .regex(/^[^/\s]+\/[^/\s]+$/)
      .optional()
      .describe('The repository the mission ran in, as `owner/name`.'),
    scope: z
      .object({
        kind: missionScopeKindSchema,
        id: missionIdSchema,
      })
      .describe('What the snapshot was taken over.'),
    status: wireStatus,
  }),
});

export type MissionStatus = z.infer<typeof missionStatus.schema>;
