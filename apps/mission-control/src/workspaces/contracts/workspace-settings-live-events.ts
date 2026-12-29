import { z } from 'zod';

/** A workspace's settings were saved, so its members' open pages read them again. */
export const workspaceSettingsChangedEventType = 'workspace.settings-changed';

export const workspaceSettingsChangedEventSchema = z.object({
  workspaceId: z.uuid().describe('The workspace whose settings changed.'),
});
