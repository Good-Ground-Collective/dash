import { z } from 'zod';

import { MessageDefinition } from '#src/envelope/message-definition.js';
import {
  harnessName,
  identifier,
} from '#src/messages/agent/agent-identifiers.js';
import { missionPlannedWaveSchema } from '#src/messages/mission/mission-planned-wave.js';
import {
  missionBasesSchema,
  missionDetailSchema,
  missionGoAheadSchema,
  missionHeldSchema,
  missionIdSchema,
  missionItemSchema,
  missionPullSchema,
  missionRepositorySchema,
  missionRunViewSchema,
  missionScopeKindSchema,
  missionSettledViewSchema,
  missionSnapshotSchema,
  missionTicketSchema,
} from '#src/messages/mission/mission-status-writer.js';
import {
  missionActionLimit,
  missionBucketLimit,
  missionNextLimit,
  missionReasonCodeLength,
  missionReasonLimit,
  missionRepositoryFieldLength,
  missionRepositoryLength,
  missionRepositoryLimit,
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
  bases: missionBasesSchema
    .optional()
    .describe(
      'The branch to start from in each repository, keyed by lowercased `owner/repo`; a repository not listed uses `baseBranch`. Absent from a flight-rules that predates it.',
    ),
});

const wireRepository = z
  .string()
  .min(1)
  .max(missionRepositoryLength)
  .nullable()
  .optional()
  .describe(
    'The repository the ticket was resolved to; null when unresolved. Absent from a flight-rules that predates it.',
  );

const wireRepositoryEntry = missionRepositorySchema
  .omit({ clonePath: true })
  .extend({
    repository: z.string().min(1).max(missionRepositoryLength),
    signals: z
      .string()
      .min(1)
      .max(missionRepositoryFieldLength)
      .describe(
        'Open on the wire: a value outside `missionRepositorySignals` shows as itself.',
      ),
    policyMode: z
      .string()
      .min(1)
      .max(missionRepositoryFieldLength)
      .nullable()
      .describe(
        'Open on the wire: a value outside `missionPolicyModes` shows as itself.',
      ),
  });

const wireItem = missionItemSchema.omit({ clonePath: true }).extend({
  ticket: wireTicket,
  plannedWave: missionPlannedWaveSchema
    .optional()
    .describe(
      'The wave the ticket was planned in, counted over all tickets, finished ones included. Absent from a flight-rules that predates it.',
    ),
  repository: wireRepository,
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
    held: missionHeldSchema
      .nullable()
      .optional()
      .describe(
        'Null when the run is not held. Absent from a flight-rules that predates it.',
      ),
    settled: z
      .array(missionSettledViewSchema.extend({ action: missionAction }))
      .max(missionSettledLimit),
  })
  .nullable()
  .optional()
  .describe(
    'The stored go-ahead, including the trusted review logins, the hold, and the settled items with their free-text reasons. Absent from a flight-rules that predates it.',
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
    repositories: z
      .array(wireRepositoryEntry)
      .max(missionRepositoryLimit)
      .optional()
      .describe(
        'One entry per repository the open tickets resolved to, sorted by name. Absent from a flight-rules that predates it. The clone path flight-rules also prints is dropped: it is a local path.',
      ),
    run: wireRun,
  })
  .describe(
    'The flight-rules `mission status` v1 JSON. Unknown fields are stripped.',
  );

/** One snapshot of a mission, as `flight-rules mission status` printed it, plus the session it was taken for. */
export const missionStatus = new MessageDefinition({
  kind: 'mission.status',
  version: '1.4',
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
