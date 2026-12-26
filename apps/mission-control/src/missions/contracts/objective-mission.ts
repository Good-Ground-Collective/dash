import { missionStatus } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import { missionChatSchema } from '#src/missions/contracts/mission-chat.ts';
import { objectiveMissionStopSchema } from '#src/missions/contracts/mission-stop.ts';

/** The objective's tracker node id, as `PATCH /objectives/:id/overlay` takes it. */
export const objectiveMissionParamsSchema = z.object({
  id: z.string().min(1).max(200),
});

/** The initiative whose mission an epic with none of its own is shown. */
export const coveringInitiativeSchema = z.object({
  kind: z.literal('initiative'),
  id: z.string().describe('The initiative’s tracker node id.'),
  title: z.string(),
});

/** The latest mission snapshot read over an objective. */
export const objectiveMissionSchema = missionStatus.payload
  .pick({ sessionId: true, harness: true, status: true })
  .extend({
    repository: z
      .string()
      .nullable()
      .describe(
        'The repository the mission ran in, as `owner/name`, or null when the report named none.',
      ),
    reportedAt: z.iso
      .datetime({ offset: true })
      .describe('When the snapshot was taken, as the forwarder emitted it.'),
    receivedAt: z.iso
      .datetime({ offset: true })
      .describe('When Mission Control received the snapshot.'),
    stop: objectiveMissionStopSchema
      .nullable()
      .describe(
        'The latest stop asked for over the mission’s session, or null when none was.',
      ),
    coveredBy: coveringInitiativeSchema
      .nullable()
      .describe(
        'Names the initiative when the objective is an epic with no snapshot of its own and the snapshot shown is that initiative’s. A stop asked from the epic then stops the whole initiative mission. If the epic has its own unended mission task, that task is stopped instead. Null when the snapshot is the objective’s own, or when there is none to cover.',
      ),
  });

/** `GET /objectives/:id/mission`. */
export const objectiveMissionResponseSchema = z.object({
  mission: objectiveMissionSchema
    .nullable()
    .describe('Null when no mission has reported over the objective.'),
  missionChat: missionChatSchema
    .extend({
      coveredBy: coveringInitiativeSchema
        .optional()
        .describe('Set when the chat runs the covering initiative’s mission.'),
    })
    .nullable()
    .describe(
      'The workspace’s unended mission task on the objective, whoever started it, else the one that ended last, or null when none was started. It is answered whether or not a snapshot is. When `mission.coveredBy` is set and the objective has no unended mission task of its own, it is the initiative’s, when there is one.',
    ),
});

export type CoveringInitiative = z.infer<typeof coveringInitiativeSchema>;
export type ObjectiveMission = z.infer<typeof objectiveMissionSchema>;
export type ObjectiveMissionResponse = z.infer<
  typeof objectiveMissionResponseSchema
>;
