import { DBOS } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import {
  workspaceSettingsChangedEventSchema,
  workspaceSettingsChangedEventType,
} from '#src/workspaces/contracts/workspace-settings-live-events.ts';

const liveWorkspaceSettingsUpdatesPropsSchema = z.object({
  liveEvents: z.custom<LiveEvents>(),
});

/** Tells a workspace's members that its settings changed. */
export interface WorkspaceSettingsUpdates {
  /** Call it after the change has committed. A failed publish is logged and never thrown. */
  announce(props: { workspaceId: string }): void;
}

export class LiveWorkspaceSettingsUpdates implements WorkspaceSettingsUpdates {
  private readonly liveEvents: LiveEvents;

  constructor(props: z.input<typeof liveWorkspaceSettingsUpdatesPropsSchema>) {
    this.liveEvents =
      liveWorkspaceSettingsUpdatesPropsSchema.parse(props).liveEvents;
  }

  announce(props: { workspaceId: string }): void {
    const { workspaceId } = props;
    try {
      this.liveEvents.publish({
        type: workspaceSettingsChangedEventType,
        audience: { kind: 'workspace', workspaceId },
        data: workspaceSettingsChangedEventSchema.parse({ workspaceId }),
      });
    } catch (error) {
      DBOS.logger.warn(
        `Could not announce a change to the settings of workspace ${workspaceId}: ${String(error)}`,
      );
    }
  }
}
