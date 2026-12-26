import { missionScopeKinds } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

/** Sent to the workspace of the reporting key once a newer mission snapshot is stored, so an open Objective page reads it again. */
export const missionUpdatedEventType = 'mission.updated';

export const missionUpdatedEventSchema = z.object({
  repository: z
    .string()
    .describe(
      'The repository the mission ran in, as `owner/name`, or an empty string when the report named none',
    ),
  kind: z.enum(missionScopeKinds).describe('What the mission runs over'),
  id: z.string().min(1).describe('The epic or initiative id'),
});

export type MissionUpdatedEvent = z.infer<typeof missionUpdatedEventSchema>;
