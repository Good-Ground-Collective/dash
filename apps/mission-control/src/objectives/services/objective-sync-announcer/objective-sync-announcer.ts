import { z } from 'zod';

import type { RateLimitPauseRepository } from '#src/connections/repositories/rate-limit-pauses/rate-limit-pause-repository.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import {
  objectivesSyncedEventSchema,
  objectivesSyncedEventType,
  objectivesSyncFinishedEventSchema,
  objectivesSyncFinishedEventType,
} from '#src/objectives/contracts/objectives-live-events.ts';
import { RateLimitPauseMessage } from '#src/objectives/definitions/rate-limit-pause-message/rate-limit-pause-message.ts';
import type {
  ObjectiveSyncState,
  ObjectiveSyncStateReader,
} from '#src/objectives/repositories/objective-sync-states/objective-sync-state-reader.ts';
import type { ObjectiveSyncOutcome } from '#src/objectives/services/objective-reconcile/objective-reconcile.ts';

export interface ObjectiveSyncAnnouncer {
  /**
   * Says how a read of the connection ended: to its owner whatever the ending, and to every open
   * browser too when the read stored objectives.
   */
  announce(props: {
    connectionId: string;
    status: ObjectiveSyncOutcome['status'];
  }): Promise<void>;
}

const liveObjectiveSyncAnnouncerPropsSchema = z.object({
  liveEvents: z.custom<LiveEvents>(),
  syncStates: z.custom<ObjectiveSyncStateReader>(),
  pauses: z.custom<Pick<RateLimitPauseRepository, 'pausedUntil'>>(),
});

export class LiveObjectiveSyncAnnouncer implements ObjectiveSyncAnnouncer {
  private readonly liveEvents: LiveEvents;
  private readonly syncStates: ObjectiveSyncStateReader;
  private readonly pauses: Pick<RateLimitPauseRepository, 'pausedUntil'>;

  constructor(props: z.input<typeof liveObjectiveSyncAnnouncerPropsSchema>) {
    const parsed = liveObjectiveSyncAnnouncerPropsSchema.parse(props);
    this.liveEvents = parsed.liveEvents;
    this.syncStates = parsed.syncStates;
    this.pauses = parsed.pauses;
  }

  async announce(props: {
    connectionId: string;
    status: ObjectiveSyncOutcome['status'];
  }): Promise<void> {
    const { connectionId, status } = props;
    if (status === 'synced') {
      this.liveEvents.publish({
        type: objectivesSyncedEventType,
        audience: { kind: 'workspace' },
        data: objectivesSyncedEventSchema.parse({ connectionId }),
      });
    }

    const state = await this.syncStates.stateOf({ connectionId });
    if (state === null || state.ownerUserId === null) {
      return;
    }
    this.liveEvents.publish({
      type: objectivesSyncFinishedEventType,
      audience: { kind: 'person', userId: state.ownerUserId },
      data: objectivesSyncFinishedEventSchema.parse({
        connectionId,
        status,
        message: await this.message({ connectionId, status, state }),
        finishedAt: new Date().toISOString(),
      }),
    });
  }

  /**
   * The stored error, except for a read skipped by a pause: a pause another read of the same
   * credential hit leaves no error on this connection.
   */
  private async message(props: {
    connectionId: string;
    status: ObjectiveSyncOutcome['status'];
    state: ObjectiveSyncState;
  }): Promise<string | null> {
    const { state } = props;
    if (props.status !== 'skipped') {
      return state.lastError;
    }
    const shared = await this.pauses.pausedUntil({
      connectionId: props.connectionId,
    });
    const resetAt = new Date(
      Math.max(shared?.getTime() ?? 0, state.rateLimitedUntil?.getTime() ?? 0),
    );
    return resetAt > new Date()
      ? RateLimitPauseMessage.of({ provider: state.provider, resetAt })
      : state.lastError;
  }
}
