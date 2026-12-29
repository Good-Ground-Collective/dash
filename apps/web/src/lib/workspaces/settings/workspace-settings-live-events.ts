import { z } from 'zod';
import type { LiveEventDefinition } from '#lib/live/live-event-stream.ts';

/** The workspace settings events on Mission Control's `/events`. */
export class WorkspaceSettingsLiveEvents {
  /** A member saved the workspace's settings. */
  static readonly CHANGED: LiveEventDefinition<{ workspaceId: string }> = {
    name: 'workspace.settings-changed',
    schema: z.object({ workspaceId: z.uuid() }),
  };
}
