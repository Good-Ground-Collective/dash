import { DBOS } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import {
  agentProfilesUpdatedEventSchema,
  agentProfilesUpdatedEventType,
} from '#src/agent-profiles/contracts/agent-profiles-live-events.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';

const liveAgentProfileUpdatesPropsSchema = z.object({
  liveEvents: z.custom<LiveEvents>(),
});

/** Tells the open settings pages of a workspace's members that one of its agent profiles changed, so they read them again. */
export interface AgentProfileUpdates {
  /** Call it after the change has committed. A failed publish is logged and never thrown. */
  announce(props: { workspaceId: string; agentProfileId: string }): void;
}

export class LiveAgentProfileUpdates implements AgentProfileUpdates {
  private readonly liveEvents: LiveEvents;

  constructor(props: z.input<typeof liveAgentProfileUpdatesPropsSchema>) {
    this.liveEvents =
      liveAgentProfileUpdatesPropsSchema.parse(props).liveEvents;
  }

  announce(props: { workspaceId: string; agentProfileId: string }): void {
    try {
      this.liveEvents.publish({
        type: agentProfilesUpdatedEventType,
        audience: { kind: 'workspace', workspaceId: props.workspaceId },
        data: agentProfilesUpdatedEventSchema.parse({
          id: props.agentProfileId,
        }),
      });
    } catch (error) {
      DBOS.logger.warn(
        `Could not announce a change to agent profile ${props.agentProfileId}: ${String(error)}`,
      );
    }
  }
}
