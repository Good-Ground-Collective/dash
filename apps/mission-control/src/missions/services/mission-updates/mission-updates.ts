import { DBOS } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { MissionScopeKind } from '#src/missions/contracts/mission-status-record.ts';
import {
  missionUpdatedEventSchema,
  missionUpdatedEventType,
} from '#src/missions/contracts/missions-live-events.ts';

const missionUpdatesPropsSchema = z.object({
  liveEvents: z.custom<LiveEvents>(),
});

/** Tells one person's open Objective pages that a mission changed, so they read it again. */
export class MissionUpdates {
  private readonly liveEvents: LiveEvents;

  constructor(props: z.input<typeof missionUpdatesPropsSchema>) {
    this.liveEvents = missionUpdatesPropsSchema.parse(props).liveEvents;
  }

  /** Publishes `mission.updated` to `userId` for the mission in `repository` (an empty string for none) over `scopeKind` `scopeId`. Call it after the change has committed. A failed publish is logged with `what` and never thrown. */
  announce(props: {
    userId: string;
    repository: string;
    scopeKind: MissionScopeKind;
    scopeId: string;
    what: string;
  }): void {
    try {
      this.liveEvents.publish({
        type: missionUpdatedEventType,
        audience: { kind: 'person', userId: props.userId },
        data: missionUpdatedEventSchema.parse({
          repository: props.repository,
          kind: props.scopeKind,
          id: props.scopeId,
        }),
      });
    } catch (error) {
      DBOS.logger.warn(`Could not announce ${props.what}: ${String(error)}`);
    }
  }
}
