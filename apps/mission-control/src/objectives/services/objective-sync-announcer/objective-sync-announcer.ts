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
import { ReadFailureMessage } from '#src/objectives/definitions/read-failure-message/read-failure-message.ts';
import type {
  ObjectiveSyncState,
  ObjectiveSyncStateReader,
} from '#src/objectives/repositories/objective-sync-states/objective-sync-state-reader.ts';
import type { ObjectiveSyncOutcome } from '#src/objectives/services/objective-reconcile/objective-reconcile.ts';

/**
 * How a read ended: with its outcome, or `abandoned` when it gave up after its retries without
 * one.
 */
export type ObjectiveSyncEnding =
  ObjectiveSyncOutcome | { status: 'abandoned' };

export interface ObjectiveSyncAnnouncer {
  /**
   * Says how a read of the connection ended, to the connection's workspace whatever the ending,
   * and that its objectives changed when the read stored them. An abandoned read is told as
   * failed. Publishes nothing when it rejects, so announcing again repeats no event.
   */
  announce(props: {
    connectionId: string;
    ending: ObjectiveSyncEnding;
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
    ending: ObjectiveSyncEnding;
  }): Promise<void> {
    const { connectionId, ending } = props;
    const { status } = ending;
    const state = await this.syncStates.stateOf({ connectionId });
    const finished =
      state === null
        ? null
        : {
            workspaceId: state.workspaceId,
            message: await this.message({ connectionId, status, state }),
          };

    if (ending.status === 'synced') {
      this.liveEvents.publish({
        type: objectivesSyncedEventType,
        audience: { kind: 'workspace', workspaceId: ending.workspaceId },
        data: objectivesSyncedEventSchema.parse({ connectionId }),
      });
    }
    if (finished === null) {
      return;
    }
    this.liveEvents.publish({
      type: objectivesSyncFinishedEventType,
      audience: { kind: 'workspace', workspaceId: finished.workspaceId },
      data: objectivesSyncFinishedEventSchema.parse({
        connectionId,
        status: status === 'abandoned' ? 'failed' : status,
        message: finished.message,
        finishedAt: new Date().toISOString(),
      }),
    });
  }

  /**
   * The stored error, with two exceptions. A pause another read of the same credential hit
   * leaves no error on a connection whose read it skipped. An abandoned read recorded nothing,
   * so any stored error belongs to an earlier one.
   */
  private async message(props: {
    connectionId: string;
    status: ObjectiveSyncEnding['status'];
    state: ObjectiveSyncState;
  }): Promise<string | null> {
    const { status, state } = props;
    if (status === 'abandoned') {
      return ReadFailureMessage.of(state);
    }
    if (status === 'failed') {
      return state.lastError ?? ReadFailureMessage.of(state);
    }
    if (status !== 'skipped') {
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
