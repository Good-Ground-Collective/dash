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
  announce(props: { connectionId: string }): void;
}

/**
 * Publishes `objectives.synced` to every open browser and rewrites no stored row: a stored ticket
 * keeps only the P it was read with, not the tracker's raw value, so there is nothing to map again.
 */
export class LiveFieldMappingChangeAnnouncer implements FieldMappingChangeAnnouncer {
  private readonly liveEvents: LiveEvents;

  constructor(
    props: z.input<typeof liveFieldMappingChangeAnnouncerPropsSchema>,
  ) {
    this.liveEvents =
      liveFieldMappingChangeAnnouncerPropsSchema.parse(props).liveEvents;
  }

  announce(props: { connectionId: string }): void {
    this.liveEvents.publish({
      type: objectivesSyncedEventType,
      audience: { kind: 'workspace' },
      data: objectivesSyncedEventSchema.parse({
        connectionId: props.connectionId,
      }),
    });
  }
}
