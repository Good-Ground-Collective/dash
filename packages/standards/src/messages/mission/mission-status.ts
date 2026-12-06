import { z } from 'zod';

import { MessageDefinition } from '#src/envelope/message-definition.js';
import {
  harnessName,
  identifier,
} from '#src/messages/agent/agent-identifiers.js';

/** What a mission runs over. */
export const missionScopeKinds = ['epic', 'initiative'] as const;

/** The one thing a mission item asks for next. `none` means nothing is left for an agent to do. */
export const missionActions = [
  'start',
  'merge',
  'remediate',
  'close',
  'wait',
  'human',
  'none',
] as const;

/** A ticket's status, normalized across GitHub and Jira. */
export const missionTicketStatuses = [
  'todo',
  'in-progress',
  'in-review',
  'done',
] as const;

/** The most items one bucket carries. */
export const missionBucketLimit = 200;

const ticketId = z.string().min(1).max(64);

const missionItem = z.object({
  ticket: z.object({
    id: ticketId,
    title: z.string().min(1).max(500),
    status: z.enum(missionTicketStatuses),
    epicId: ticketId,
  }),
  wave: z.number().int().min(0).max(1000),
  action: z.enum(missionActions),
  pr: z
    .object({
      number: z.number().int().min(1).max(2147483647),
      url: z.string().min(1).max(512),
      state: z.string().min(1).max(32),
      isDraft: z.boolean(),
      headSha: z.string().min(1).max(64),
      baseRefName: z.string().min(1).max(256),
    })
    .nullable()
    .describe('Null when no pull request matches the ticket.'),
  reasons: z
    .array(
      z.object({
        code: z
          .string()
          .min(1)
          .max(64)
          .describe(
            'Open on the wire; flight-rules documents its enum separately.',
          ),
        detail: z.string().max(1000),
      }),
    )
    .max(20),
});

const bucket = z.array(missionItem).max(missionBucketLimit);

const count = z.number().int().min(0).max(100000);

/** One snapshot of a mission, as `flight-rules mission status` printed it, plus the session it was taken for. */
export const missionStatus = new MessageDefinition({
  kind: 'mission.status',
  version: '1.0',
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
        kind: z.enum(missionScopeKinds),
        id: ticketId,
      })
      .describe('What the snapshot was taken over.'),
    status: z
      .object({
        v: z
          .literal(1)
          .describe(
            'The flight-rules v1 JSON version. A reader ignores any other value.',
          ),
        scope: z.object({
          kind: z.enum(missionScopeKinds),
          id: ticketId,
          title: z.string().min(1).max(500),
        }),
        epicInFlight: ticketId
          .nullable()
          .describe('The epic the mission works now, null when none is open.'),
        complete: z.boolean().describe('True when every ticket is in `done`.'),
        next: z
          .array(z.enum(missionActions))
          .max(missionActions.length)
          .describe('The agent actions present, sorted.'),
        counts: z.object({
          startable: count,
          inFlight: count,
          mergeable: count,
          awaitingHuman: count,
          blocked: count,
          done: count,
        }),
        startable: bucket,
        inFlight: bucket,
        mergeable: bucket,
        awaitingHuman: bucket,
        blocked: bucket,
        done: bucket,
        cycles: z
          .array(z.array(ticketId).max(missionBucketLimit))
          .max(50)
          .describe('Each entry lists the ticket ids of one dependency cycle.'),
        crossEpicEdges: z
          .array(
            z.object({
              ticket: ticketId,
              ticketEpic: ticketId,
              blockedBy: ticketId,
              blockerEpic: ticketId.nullable(),
              justification: z.string().max(1000).nullable(),
            }),
          )
          .max(missionBucketLimit),
        warnings: z.array(z.string().max(500)).max(50),
      })
      .describe(
        'The flight-rules `mission status` v1 JSON. Unknown fields are stripped.',
      ),
  }),
});

export type MissionStatus = z.infer<typeof missionStatus.schema>;
