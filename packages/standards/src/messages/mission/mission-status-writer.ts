import { z } from 'zod';

import { missionPlannedWaveSchema } from '#src/messages/mission/mission-planned-wave.js';
import { missionRepositorySchema } from '#src/messages/mission/mission-repository.js';
import {
  missionActions,
  missionAgentActions,
  missionBaseLimit,
  missionBucketLimit,
  missionClonePathLength,
  missionCycleLimit,
  missionDetailLimit,
  missionExclusions,
  missionIdLimit,
  missionJustificationLength,
  missionPullStates,
  missionReasonCodes,
  missionReasonLimit,
  missionRepositoryLength,
  missionRepositoryLimit,
  missionScopeKinds,
  missionSettledLimit,
  missionSettleReasonLength,
  missionSubsetLimit,
  missionTicketStatuses,
  missionTitleLimit,
  missionTrustedLoginLength,
  missionTrustedLoginLimit,
  missionWarningLength,
  missionWarningLimit,
  missionWaveLimit,
} from '#src/messages/mission/mission-vocabulary.js';

export {
  type MissionRepository,
  missionRepositorySchema,
} from '#src/messages/mission/mission-repository.js';

/** An action flight-rules reports today. */
export const missionActionSchema = z.enum(missionActions);

/** A reason code flight-rules reports today. */
export const missionReasonCodeSchema = z.enum(missionReasonCodes);

/** What a mission runs over. */
export const missionScopeKindSchema = z.enum(missionScopeKinds);

/** The detail beside a reason code. */
export const missionDetailSchema = z.string().max(missionDetailLimit);

/** A ticket or epic id: a bare number or key, or `owner/repo#n` for an issue outside the configured repository. */
export const missionIdSchema = z.string().min(1).max(missionIdLimit);

/** The pull request an item is held against. */
export const missionPullSchema = z.object({
  number: z.number().int().min(1).max(2147483647),
  url: z.string().min(1).max(512),
  state: z.enum(missionPullStates),
  isDraft: z.boolean(),
  headSha: z.string().min(1).max(64),
  baseRefName: z.string().min(1).max(256),
});

/** The ticket an item is about. */
export const missionTicketSchema = z.object({
  id: missionIdSchema,
  title: z.string().min(1).max(missionTitleLimit),
  status: z.enum(missionTicketStatuses).describe('Normalized across trackers.'),
  epicId: missionIdSchema,
  repository: z
    .string()
    .max(missionRepositoryLength)
    .regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/, 'expected "owner/repo"')
    .nullable()
    .describe(
      'Repository (owner/repo) the ticket belongs in; null when unset or malformed.',
    ),
});

/** One reason an item sits where it does. */
export const missionReasonSchema = z.object({
  code: missionReasonCodeSchema,
  detail: missionDetailSchema,
});

/** One item of a bucket, as flight-rules writes it: every value a known one. */
export const missionItemSchema = z.object({
  ticket: missionTicketSchema,
  wave: z
    .number()
    .int()
    .min(0)
    .max(missionWaveLimit)
    .describe(
      'Never negative: a done ticket is wave 0; a ticket in or behind a dependency cycle is one past the last planned wave.',
    ),
  plannedWave: missionPlannedWaveSchema.optional(),
  repository: z
    .string()
    .max(missionRepositoryLength)
    .nullable()
    .describe(
      'The repository the ticket was resolved to: its own `repository`, else config `repo` when no ticket in the mission names a different one. Null when unresolved.',
    ),
  clonePath: z
    .string()
    .max(missionClonePathLength)
    .nullable()
    .describe(
      'The local clone that repository is read from; null when there is none or more than one.',
    ),
  action: missionActionSchema,
  pr: missionPullSchema
    .nullable()
    .describe(
      'Null when no pull request matches the ticket. With several matches, an open one beats a merged one, then the highest number wins.',
    ),
  reasons: z.array(missionReasonSchema).min(1).max(missionReasonLimit),
  excludedBy: z
    .enum(missionExclusions)
    .nullable()
    .describe(
      'Why `next` leaves the item out: a holding settled entry, or a ticket outside the go-ahead subset. Null when it counts.',
    ),
});

/** A dependency that crosses from one epic into another. */
export const missionCrossEpicEdgeSchema = z.object({
  ticket: missionIdSchema,
  ticketEpic: missionIdSchema,
  blockedBy: missionIdSchema,
  blockerEpic: missionIdSchema.nullable(),
  justification: z.string().max(missionJustificationLength).nullable(),
});

/** The branch to start from in each repository, bounded to `missionBaseLimit` entries. */
export const missionBasesSchema = z
  .record(
    z.string().min(1).max(missionRepositoryLength),
    z.string().min(1).max(256),
  )
  .refine((bases) => Object.keys(bases).length <= missionBaseLimit, {
    error: `At most ${missionBaseLimit} repositories.`,
  })
  .meta({ maxProperties: missionBaseLimit });

/** What `mission start` recorded when the person gave the go-ahead. */
export const missionGoAheadSchema = z.object({
  givenAt: z
    .string()
    .min(1)
    .max(64)
    .describe(
      'When `mission start` recorded the go-ahead, as an ISO 8601 UTC time.',
    ),
  trustedLogins: z
    .array(z.string().min(1).max(missionTrustedLoginLength))
    .max(missionTrustedLoginLimit)
    .describe('Review logins whose threads remediation may fix.'),
  baseBranch: z
    .string()
    .min(1)
    .max(256)
    .nullable()
    .describe(
      'The branch every repository branches from unless `bases` names its own; null when none was given.',
    ),
  bases: missionBasesSchema
    .default({})
    .describe(
      'The branch to start from in each repository, keyed by lowercased `owner/repo`; a repository not listed uses `baseBranch`, or its default branch when that is null.',
    ),
  subset: z
    .array(missionIdSchema)
    .min(1)
    .max(missionSubsetLimit)
    .nullable()
    .describe('The tickets the go-ahead covers; null means the whole scope.'),
});

/** An item the mission gave up on, as it is stored. */
export const missionSettledItemSchema = z.object({
  ticket: missionIdSchema,
  action: missionActionSchema.describe(
    'The action the item reported when it was settled.',
  ),
  headSha: z
    .string()
    .min(1)
    .max(64)
    .nullable()
    .describe(
      'The pull request head when it was settled; null without a pull request.',
    ),
  reason: z.string().min(1).max(missionSettleReasonLength),
  settledAt: z.string().min(1).max(64),
});

/** A settled item with whether it still holds. */
export const missionSettledViewSchema = missionSettledItemSchema.extend({
  holds: z
    .boolean()
    .describe(
      'True while the ticket still reports the same action and pull request head; only a holding item is left out of `next`.',
    ),
});

/** When a mission run was held, and who held it. */
export const missionHeldSchema = z.object({
  at: z.iso.datetime().describe('When the run was held.'),
  by: z
    .string()
    .min(1)
    .max(missionTrustedLoginLength)
    .nullable()
    .describe('The login that held the run; null when not known.'),
});

/** The stored go-ahead, hold and settled items of a started mission. */
export const missionRunViewSchema = z.object({
  goAhead: missionGoAheadSchema,
  held: missionHeldSchema.nullable().describe('Null when the run is not held.'),
  settled: z.array(missionSettledViewSchema).max(missionSettledLimit),
});

const bucket = z.array(missionItemSchema).max(missionBucketLimit);

/**
 * The complete output of `flight-rules mission status`, as flight-rules writes it. Every action,
 * code and bound is a known one, so a writer can validate what it prints against it. Readers
 * parse `missionStatus` instead, which accepts values a later flight-rules adds.
 */
export const missionSnapshotSchema = z.object({
  v: z.literal(1),
  scope: z.object({
    kind: missionScopeKindSchema,
    id: missionIdSchema,
    title: z.string().min(1).max(missionTitleLimit),
  }),
  epicInFlight: missionIdSchema
    .nullable()
    .describe('Null when no epic has open tickets.'),
  complete: z
    .boolean()
    .describe(
      'True only when every ticket is done and no close is pending, whether for an open epic or a stale status label. A close the mission was told to leave out (subset) or gave up on (settled) does not keep it false.',
    ),
  next: z
    .array(z.enum(missionAgentActions))
    .describe(
      'The sorted set of `start`, `merge`, `remediate` and `close` present, leaving out settled items and tickets outside the subset.',
    ),
  counts: z.object({
    startable: z.number().int().min(0),
    inFlight: z.number().int().min(0),
    mergeable: z.number().int().min(0),
    awaitingHuman: z.number().int().min(0),
    blocked: z.number().int().min(0),
    done: z.number().int().min(0),
  }),
  startable: bucket,
  inFlight: bucket,
  mergeable: bucket,
  awaitingHuman: bucket,
  blocked: bucket,
  done: bucket,
  cycles: z
    .array(z.array(missionIdSchema).max(missionBucketLimit))
    .max(missionCycleLimit)
    .describe(
      'One sorted id list per strongly connected component of the blocked-by graph among open tickets, ordered by first id.',
    ),
  crossEpicEdges: z.array(missionCrossEpicEdgeSchema).max(missionBucketLimit),
  repositories: z
    .array(missionRepositorySchema)
    .max(missionRepositoryLimit)
    .describe(
      'One entry per repository the open tickets resolved to, sorted by name, with where its pull requests and merge policy were read from.',
    ),
  warnings: z
    .array(z.string().max(missionWarningLength))
    .max(missionWarningLimit),
  run: missionRunViewSchema
    .nullable()
    .describe(
      'The stored go-ahead, hold and settled items of a started mission in this checkout; null when none is stored.',
    ),
});

export type MissionAction = z.infer<typeof missionActionSchema>;
export type MissionReasonCode = z.infer<typeof missionReasonCodeSchema>;
export type MissionItem = z.infer<typeof missionItemSchema>;
export type MissionCrossEpicEdge = z.infer<typeof missionCrossEpicEdgeSchema>;
export type MissionGoAhead = z.infer<typeof missionGoAheadSchema>;
export type MissionHeld = z.infer<typeof missionHeldSchema>;
export type MissionSettledItem = z.infer<typeof missionSettledItemSchema>;
export type MissionSettledView = z.infer<typeof missionSettledViewSchema>;
export type MissionRunView = z.infer<typeof missionRunViewSchema>;
export type MissionSnapshot = z.infer<typeof missionSnapshotSchema>;
