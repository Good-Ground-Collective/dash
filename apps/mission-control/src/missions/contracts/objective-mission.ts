import { missionStatus } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import { missionChatSchema } from '#src/missions/contracts/mission-chat.ts';
import { objectiveMissionStopSchema } from '#src/missions/contracts/mission-stop.ts';

/** The objective's tracker node id, as `PATCH /objectives/:id/overlay` takes it. */
export const objectiveMissionParamsSchema = z.object({
  id: z.string().min(1).max(200),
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
  });

/** `GET /objectives/:id/mission`. */
export const objectiveMissionResponseSchema = z.object({
  mission: objectiveMissionSchema
    .nullable()
    .describe('Null when no mission has reported over the objective.'),
  missionChat: missionChatSchema
    .nullable()
    .describe(
      'The person’s unended mission task on the objective, else the one that ended last, or null when they have started none. It is answered whether or not a snapshot is.',
    ),
});

export type ObjectiveMission = z.infer<typeof objectiveMissionSchema>;
export type ObjectiveMissionResponse = z.infer<
  typeof objectiveMissionResponseSchema
>;
