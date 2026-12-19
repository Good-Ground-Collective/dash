import { DBOS } from '@dbos-inc/dbos-sdk';
import type { MissionScopeKeyValue } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import {
  missionNotesChangedEventSchema,
  missionNotesChangedEventType,
} from '#src/memory/contracts/memory-live-events.ts';

const missionNoteUpdatesPropsSchema = z.object({
  liveEvents: z.custom<LiveEvents>(),
});

/** Tells one person's open Objective pages that the notes of an epic or initiative changed, so they read them again. */
export class MissionNoteUpdates {
  private readonly liveEvents: LiveEvents;

  constructor(props: z.input<typeof missionNoteUpdatesPropsSchema>) {
    this.liveEvents = missionNoteUpdatesPropsSchema.parse(props).liveEvents;
  }

  /** Publishes `mission.notes-changed` to `userId` for `scope`. Call it after the change has committed. A failed publish is logged and never thrown. */
  announce(props: { userId: string; scope: MissionScopeKeyValue }): void {
    try {
      this.liveEvents.publish({
        type: missionNotesChangedEventType,
        audience: { kind: 'person', userId: props.userId },
        data: missionNotesChangedEventSchema.parse(props.scope),
      });
    } catch (error) {
      DBOS.logger.warn(`Could not announce changed notes: ${String(error)}`);
    }
  }
}
