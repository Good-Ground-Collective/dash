import { z } from 'zod';

import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import {
  objectivesSyncedEventSchema,
  objectivesSyncedEventType,
} from '#src/objectives/contracts/objectives-live-events.ts';

const liveFieldMappingChangeAnnouncerPropsSchema = z.object({
  liveEvents: z.custom<LiveEvents>(),
});

/** Says that a connection's priority and due date mapping changed. */
export interface FieldMappingChangeAnnouncer {
  announce(props: { connectionId: string; workspaceId: string }): void;
}

/**
 * Publishes `objectives.synced` to the connection's workspace, whose open browsers each read again the tickets a changed
 * value re-staged. A changed field shows once the connection is next read.
 */
export class LiveFieldMappingChangeAnnouncer implements FieldMappingChangeAnnouncer {
  private readonly liveEvents: LiveEvents;

  constructor(
    props: z.input<typeof liveFieldMappingChangeAnnouncerPropsSchema>,
  ) {
    this.liveEvents =
      liveFieldMappingChangeAnnouncerPropsSchema.parse(props).liveEvents;
  }

  announce(props: { connectionId: string; workspaceId: string }): void {
    this.liveEvents.publish({
      type: objectivesSyncedEventType,
      audience: { kind: 'workspace', workspaceId: props.workspaceId },
      data: objectivesSyncedEventSchema.parse({
        connectionId: props.connectionId,
      }),
    });
  }
}
