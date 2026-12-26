import { DBOS } from '@dbos-inc/dbos-sdk';
import type { MissionScopeKeyValue } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import type {
  LiveEventAudience,
  WorkspacePersonLiveEvent,
} from '#src/live/contracts/live-event.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import {
  missionNotesChangedEventSchema,
  missionNotesChangedEventType,
} from '#src/memory/contracts/memory-live-events.ts';

const missionNoteUpdatesPropsSchema = z.object({
  liveEvents: z.custom<LiveEvents>(),
});

/** Tells open Objective pages that the notes of an epic or initiative changed, so they read them again. */
export class MissionNoteUpdates {
  private readonly liveEvents: LiveEvents;

  constructor(props: z.input<typeof missionNoteUpdatesPropsSchema>) {
    this.liveEvents = missionNoteUpdatesPropsSchema.parse(props).liveEvents;
  }

  /** Publishes `mission.notes-changed` to the members acting in `workspaceId` for `scope`. Call it after the change has committed. A failed publish is logged and never thrown. */
  announce(props: { workspaceId: string; scope: MissionScopeKeyValue }): void {
    this.publish({
      audience: { kind: 'workspace', workspaceId: props.workspaceId },
      scope: props.scope,
    });
  }

  /** As `announce`, but to `userId` alone, while they are a member of `workspaceId`, for a change only their own view shows. */
  announceToReader(props: {
    userId: string;
    workspaceId: string;
    scope: MissionScopeKeyValue;
  }): void {
    this.publish({
      audience: {
        kind: 'person',
        userId: props.userId,
        workspaceId: props.workspaceId,
      },
      scope: props.scope,
    });
  }

  private publish(props: {
    audience:
      | Extract<LiveEventAudience, { kind: 'workspace' }>
      | WorkspacePersonLiveEvent['audience'];
    scope: MissionScopeKeyValue;
  }): void {
    try {
      this.liveEvents.publish({
        type: missionNotesChangedEventType,
        audience: props.audience,
        data: missionNotesChangedEventSchema.parse(props.scope),
      });
    } catch (error) {
      DBOS.logger.warn(`Could not announce changed notes: ${String(error)}`);
    }
  }
}
