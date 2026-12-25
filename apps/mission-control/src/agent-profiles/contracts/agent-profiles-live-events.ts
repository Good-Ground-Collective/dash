import { z } from 'zod';

/** Sent to the workspace after one of its agent profiles is created, edited, archived, unarchived, assigned benches or has its GitHub App connected or disconnected, so open settings pages read them again. */
export const agentProfilesUpdatedEventType = 'agent-profiles.updated';

export const agentProfilesUpdatedEventSchema = z.object({
  id: z.uuid().describe('The agent profile that changed.'),
});
