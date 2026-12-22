import { z } from 'zod';

/** Sent to the owner after one of their agent profiles is created, edited, archived or unarchived, so open settings pages read them again. */
export const agentProfilesUpdatedEventType = 'agent-profiles.updated';

export const agentProfilesUpdatedEventSchema = z.object({
  id: z.uuid().describe('The agent profile that changed.'),
});
